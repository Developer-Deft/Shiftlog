import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const stages = ["Investigating", "Monitoring", "Resolved"];
const format = (date) =>
  new Date(date).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
async function request(path = "", method = "GET", data) {
  const response = await fetch("/api/incidents" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}

function Editor({ item, close, saved }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    try {
      saved(
        item
          ? await request("/" + item._id, "PATCH", {
              ...data,
              revision: item.revision,
            })
          : await request("", "POST", data),
      );
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={close}
    >
      <button className="close" onClick={close} aria-label="Close">
        ×
      </button>
      <h2>{item?.title || "New incident"}</h2>
      {item && (
        <>
          <p>
            {item.service} · {item.owner} · {item.severity}
          </p>
          <section>
            {[...item.history].reverse().map((entry, i) => (
              <article key={i}>
                <strong>{entry.status}</strong> · {format(entry.updated)}
                <div>{entry.note}</div>
              </article>
            ))}
          </section>
        </>
      )}
      <form onSubmit={submit}>
        {item ? (
          <label>
            Status
            <select name="status" defaultValue={item.status}>
              {stages.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        ) : (
          <>
            {["Title", "Service", "Owner"].map((name) => (
              <label key={name}>
                {name}
                <input
                  required
                  name={name.toLowerCase()}
                  maxLength={name === "Title" ? 100 : 40}
                />
              </label>
            ))}
            <label>
              Severity
              <select name="severity" defaultValue="P2">
                <option value="P1">P1 · Critical</option>
                <option value="P2">P2 · Major</option>
                <option value="P3">P3 · Minor</option>
              </select>
            </label>
          </>
        )}
        <label>
          Handoff note
          <textarea
            name="note"
            required
            maxLength="500"
            placeholder="What happened and what should the next shift check?"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {item ? "Save update" : "Create incident"}
        </button>
      </form>
    </dialog>
  );
}

function Handoff() {
  const [summary, setSummary] = useState("");
  const [feedback, setFeedback] = useState("");
  const [loading, setLoading] = useState(false);
  async function prepare() {
    setLoading(true);
    setFeedback("");
    try {
      const open = (await request())
        .filter((i) => i.status !== "Resolved")
        .sort((a, b) => a.severity.localeCompare(b.severity));
      const lines = open.map((i) =>
        [
          `[${i.severity}] ${i.title}`,
          `${i.service} · ${i.status} · ${i.owner} · ${format(i.updated)}`,
          i.history.at(-1).note,
        ].join("\n"),
      );
      setSummary(
        [
          `Shiftlog · ${new Date().toLocaleString()} · ${open.length} open`,
          ...lines,
        ].join("\n\n"),
      );
    } catch {
      setFeedback("Could not load the latest handoff. Try again.");
    } finally {
      setLoading(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(summary);
      setFeedback("Copied to clipboard.");
    } catch {
      setFeedback("Select the summary and copy it manually.");
    }
  }
  return (
    <div className="handoff">
      <div>
        <strong>Shift handoff</strong>
        <small>
          All open incidents, highest priority first. Board filters don’t apply.
        </small>
      </div>
      <button disabled={loading} onClick={prepare}>
        {loading ? "Preparing…" : "Preview handoff →"}
      </button>
      {!summary && feedback && <span role="alert">{feedback}</span>}
      {summary && (
        <dialog
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={() => {
            setSummary("");
            setFeedback("");
          }}
        >
          <button
            className="close"
            aria-label="Close handoff"
            onClick={() => {
              setSummary("");
              setFeedback("");
            }}
          >
            ×
          </button>
          <h2>Shift handoff</h2>
          <p>Review the latest notes before sharing.</p>
          <textarea
            aria-label="Handoff summary"
            readOnly
            value={summary}
            onFocus={(e) => e.target.select()}
          />
          <button className="primary" onClick={copy}>
            Copy summary
          </button>
          <p role="status">{feedback}</p>
        </dialog>
      )}
    </div>
  );
}

function Board() {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState(false);
  const [message, setMessage] = useState("Loading incidents…");
  async function refresh() {
    try {
      setItems(await request());
      setMessage("");
    } catch {
      setMessage("Could not load incidents. Check the server and refresh.");
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  const visible = items.filter(
    (i) =>
      (filter === "All" || filter === i.status) &&
      [i.title, i.owner, i.service, i.severity]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <header>
        <div>
          <b>ϟ</b> Shiftlog <small>On-call desk</small>
        </div>
      </header>
      <main>
        <aside>
          <div>
            <h1>Incident board</h1>
            <p>
              Log the issue, record the next step, and brief the incoming shift.
            </p>
          </div>
          <button className="primary" onClick={() => setEditor(true)}>
            ＋ New incident
          </button>
        </aside>
        <nav>
          {["All", ...stages].map((s, i) => (
            <button
              key={s}
              aria-pressed={filter === s}
              onClick={() => setFilter(s)}
            >
              <span className={"dot s" + i} />
              {i ? s : "All incidents"}
              <strong>
                {items.filter((x) => !i || x.status === s).length}
              </strong>
            </button>
          ))}
        </nav>
        <Handoff />
        <aside>
          <input
            aria-label="Search"
            placeholder="Search incidents, services or owners"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button onClick={refresh}>↻ Refresh</button>
        </aside>
        <div className="list">
          <div className="row heading">
            <span>Incident / Service</span>
            <span>Severity</span>
            <span>Status</span>
            <span>Owner</span>
            <span>Last updated</span>
          </div>
          {visible.map((i) => (
            <button key={i._id} className="row" onClick={() => setEditor(i)}>
              <span>
                <strong>{i.title}</strong>
                <small>{i.service}</small>
              </span>
              <span className={i.severity}>{i.severity}</span>
              <span>
                <span className={"dot s" + (1 + stages.indexOf(i.status))} />
                {i.status}
              </span>
              <span>{i.owner}</span>
              <span>{format(i.updated)}　›</span>
            </button>
          ))}
          {(message || !visible.length) && (
            <p role="status">
              {message ||
                (items.length
                  ? "No matches. Try another search or status."
                  : "No incidents yet. Select New incident to log the first one.")}
            </p>
          )}
        </div>
      </main>
      {editor && (
        <Editor
          item={editor === true ? null : editor}
          close={() => setEditor(false)}
          saved={(item) => {
            setItems((old) => [item, ...old.filter((i) => i._id !== item._id)]);
            setEditor(false);
            setMessage("");
            setFilter("All");
            setQuery("");
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<Board />);
