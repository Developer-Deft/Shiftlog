import express from "express";
import { ObjectId } from "mongodb";

export function createApp(db) {
  const app = express();
  const incidents = db.collection("incidents");
  app.use(express.json({ limit: "8kb" }));
  app.get("/api/incidents", async (_, res) => {
    res.json(await incidents.find().sort({ updated: -1 }).toArray());
  });
  function valid(value, max) {
    return typeof value === "string" && value.trim() && value.length <= max;
  }
  app.post("/api/incidents", async (req, res) => {
    const { title, service, severity, owner, note } = req.body ?? {};
    if (
      !valid(title, 100) ||
      !valid(service, 40) ||
      !valid(owner, 40) ||
      !valid(note, 500) ||
      !["P1", "P2", "P3"].includes(severity)
    ) {
      return res.status(400).json({ error: "Check all fields and severity." });
    }
    const updated = new Date();
    const item = {
      title: title.trim(),
      service: service.trim(),
      owner: owner.trim(),
      severity,
      updated,
      status: "Investigating",
      revision: 0,
      history: [{ note: note.trim(), status: "Investigating", updated }],
    };
    await incidents.insertOne(item);
    res.status(201).json(item);
  });
  app.patch("/api/incidents/:id", async (req, res) => {
    const { status, note, revision } = req.body ?? {};
    if (
      !ObjectId.isValid(req.params.id) ||
      !valid(note, 500) ||
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      !["Investigating", "Monitoring", "Resolved"].includes(status)
    ) {
      return res
        .status(400)
        .json({ error: "Invalid update. Include a handoff note." });
    }
    const _id = new ObjectId(req.params.id);
    const updated = new Date();
    const item = await incidents.findOneAndUpdate(
      { _id, revision },
      {
        $set: { status, updated },
        $inc: { revision: 1 },
        $push: { history: { note: note.trim(), updated, status } },
      },
      { returnDocument: "after" },
    );
    if (item) return res.json(item);
    if (await incidents.findOne({ _id }))
      return res
        .status(409)
        .json({
          error:
            "Another update was saved. Refresh and review before retrying.",
        });
    res.status(404).json({ error: "Incident missing." });
  });
  app.use(express.static("dist"));
  app.use((err, req, res, next) => {
    if ([400, 413].includes(err.status))
      return res
        .status(err.status)
        .json({ error: "Invalid or oversized request." });
    console.error(err.message);
    res.status(500).json({ error: "Storage unavailable. Try again." });
  });
  return app;
}
