import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { createApp } from "./app.js";

test("incident lifecycle", async (t) => {
  const mongo = await MongoMemoryServer.create();
  t.after(() => mongo.stop());
  const client = await MongoClient.connect(mongo.getUri());
  t.after(() => client.close());
  const db = client.db("test");
  const server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  const send = (body, id = "") =>
    fetch(url + "/api/incidents" + id, {
      method: id ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const data = {
    title: "Elevated checkout latency",
    service: "Payments API",
    owner: "Asha",
    severity: "P1",
    note: "Inspect latency after rollback.",
  };
  await t.test("rejects invalid fields", async () => {
    for (const bad of [
      { owner: " " },
      { severity: "P0" },
      { note: "x".repeat(501) },
      { title: {} },
    ]) {
      assert.equal((await send({ ...data, ...bad })).status, 400);
    }
    assert.equal(await db.collection("incidents").countDocuments(), 0);
  });
  const created = await send(data);
  assert.equal(created.status, 201);
  const id = "/" + (await created.json())._id;
  const update = {
    status: "Monitoring",
    note: "Rollback complete",
    revision: 0,
  };
  await t.test(
    "rejects a whitespace-only PATCH without changing the incident",
    async () => {
      const incidents = db.collection("incidents");
      const before = await incidents.findOne();
      assert.equal("/" + before._id, id);

      const response = await send({ ...update, note: " \t\n " }, id);
      assert.equal(response.status, 400);

      const after = await incidents.findOne({ _id: before._id });
      assert.deepEqual(after, before);
    },
  );
  await t.test("validates identifiers and status", async () => {
    assert.equal((await send(update, "/bad")).status, 400);
    assert.equal((await send(update, "/" + "0".repeat(24))).status, 404);
    assert.equal(
      (await send({ ...update, status: "Unknown" }, id)).status,
      400,
    );
  });
  await t.test(
    "concurrent writes preserve one history entry per revision",
    async () => {
      const results = await Promise.all([send(update, id), send(update, id)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(
        (
          await send(
            {
              ...update,
              status: "Resolved",
              revision: 1,
              note: "Latency normal",
            },
            id,
          )
        ).status,
        200,
      );
      const [record] = await (await fetch(url + "/api/incidents")).json();
      assert.deepEqual(
        record.history.map((h) => h.status),
        ["Investigating", "Monitoring", "Resolved"],
      );
      assert.equal((await db.collection("incidents").findOne()).revision, 2);
    },
  );
  if (process.env.BROWSER_PATH)
    await t.test("browser workflow", async () => {
      const { chromium } = await import("playwright-core");
      const browser = await chromium.launch({
        executablePath: process.env.BROWSER_PATH,
      });
      try {
        const page = await browser.newPage({
          viewport: { width: 1360, height: 850 },
        });
        page.setDefaultTimeout(5000);
        await page.goto(url);
        await page.getByText(data.title).waitFor();
        await page.getByText("Preview handoff").click();
        assert.match(
          await page.getByLabel("Handoff summary").inputValue(),
          /0 open/,
        );
        await page.getByLabel("Close handoff").click();
        await page.getByText(data.title).click();
        await page.locator("select").selectOption("Monitoring");
        await page.locator("textarea").fill("Watching for recurrence");
        await page.getByText("Save update").click();
        await page.locator("dialog").waitFor({ state: "hidden" });
        for (const [title, service, owner, severity] of [
          ["Delayed delivery receipts", "Notifications", "Ravi", "P3"],
          ["Worker queue backlog", "Job runner", "Mira", "P2"],
        ]) {
          await page.getByText("New incident").click();
          for (const [key, value] of Object.entries({
            title,
            service,
            owner,
            note: "Check logs",
          }))
            await page.locator("[name=" + key + "]").fill(value);
          await page.locator("select").selectOption(severity);
          await page.getByText("Create incident").click();
          await page.getByText(title).waitFor();
        }
        await page.reload();
        await page.getByText("Worker queue backlog").waitFor();
        await page.screenshot({ path: "board.png" });
        await page.setViewportSize({ width: 375, height: 812 });
        await page.locator("nav button").nth(2).click();
        await page.getByText("Preview handoff").click();
        const preview = page.getByLabel("Handoff summary");
        const summary = await preview.inputValue();
        assert.match(summary, /3 open/);
        assert.ok(
          summary.indexOf("[P1]") < summary.indexOf("[P2]") &&
            summary.indexOf("[P2]") < summary.indexOf("[P3]"),
        );
        assert.match(summary, /Watching for recurrence/);
        assert.doesNotMatch(summary, /Rollback complete/);
        await page.evaluate(() =>
          Object.defineProperty(navigator, "clipboard", {
            value: {
              writeText: async (text) => {
                window.copied = text;
              },
            },
          }),
        );
        await page.getByText("Copy summary").click();
        assert.equal(await page.evaluate(() => window.copied), summary);
        await page.getByLabel("Close handoff").click();

        assert.equal(await page.locator("button.row").count(), 1);
        await page.getByLabel("Search").fill("unknown");
        await page.getByText(/No matches/).waitFor();
        assert.ok(
          await page.evaluate(() => document.body.scrollWidth <= innerWidth),
        );
      } finally {
        await browser.close();
      }
    });
});
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("journaled incident survives immediate MongoDB restart", async () => {
  const dbPath = await mkdtemp(join(tmpdir(), "shiftlog-"));
  for (const first of [true, false]) {
    const mongo = await MongoMemoryServer.create({
      instance: { dbPath, storageEngine: "wiredTiger" },
    });
    const client = await MongoClient.connect(mongo.getUri(), {
      writeConcern: { j: true },
    });
    try {
      const records = client.db("shiftlog").collection("incidents");
      if (first) await records.insertOne({ title: "Restart check" });
      assert.equal(await records.countDocuments({ title: "Restart check" }), 1);
    } finally {
      await client.close();
      await mongo.stop({ doCleanup: !first, force: !first });
    }
  }
});
