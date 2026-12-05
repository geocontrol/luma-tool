import express from "express";
import * as fs from "fs";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import handleMessage from "./commands";
import { runSync, lastSync, isShareable } from "./sync";
import { getState } from "./store";
import { getCalendar, listUpcomingEvents } from "./luma";
import { newEventMessage } from "./announce";
import { requireAdmin, secretsMatch, bearerToken, roomRef } from "./auth";

const port = Number(process.env.PORT ?? 5059);

// The Tool Hub has to reach this URL, so set TOOL_URL to your ngrok / Cloudflare tunnel address
const url = process.env.TOOL_URL ?? `http://localhost:${port}`;
const pollMinutes = Number(process.env.LUMA_POLL_MINUTES ?? 10);

const moduleRegistration = {
  id: "luma",
  uuid: uuidv4(),
  url,
  emoji: "📅",
  introduction: "Send !luma on to have new events from our Luma calendar posted here automatically, with updates if the time or place changes. !luma next shows what's coming up, !luma off stops it.",
  title: "Luma Events",
  description: "Shares events from a Luma calendar into the group, and keeps them up to date.",
  // needed for posting new events without being asked
  secret: process.env.LUMA_TOOL_SECRET,
  event_types: [
    "m.room.message"
  ]
}

function generateRegistrationFile() {
  fs.writeFileSync(`./${moduleRegistration.id}.json`, JSON.stringify(moduleRegistration, null, 2));
}

let syncTimer: NodeJS.Timeout | undefined;

// Luma webhooks only prompt a sync; the event is always re-fetched from the API rather than trusting the payload
function syncSoon() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, 5000);
}

async function start() {
  const app = express();
  app.use(express.json());

  app.get("/", async (req, res) => {
    const htmlPath = path.resolve(__dirname, "../web/dist/index.html")

    res.sendFile(htmlPath);
  })

  // Events forwarded by the Tool Hub. The current Hub sends no credentials with these, so they can only be
  // checked once it does: set LUMA_REQUIRE_HUB_AUTH=true to require "Authorization: Bearer <LUMA_TOOL_SECRET>".
  app.post("/", async (req, res) => {
    if (process.env.LUMA_REQUIRE_HUB_AUTH === "true" && !secretsMatch(bearerToken(req), process.env.LUMA_TOOL_SECRET))
      return res.status(401).send({ success: false });

    const event = req.body?.event;
    if (typeof event?.type !== "string" || typeof event?.room_id !== "string")
      return res.status(400).send({ success: false });

    const response = event.type === "m.room.message" ? await handleMessage(event) : undefined;

    // Never log what people wrote or who sent it: only the event type, a hashed room and whether we replied
    console.log("event", event.type, "room", roomRef(event.room_id), response ? "replied" : "ignored");

    res.send({ success: true, response });
  });

  // Luma can't send custom headers, so the token may come in the URL (?token=...); a header is preferred where possible
  app.post("/luma/webhook", async (req, res) => {
    const { LUMA_WEBHOOK_TOKEN } = process.env;
    const given = req.get("x-webhook-token") ?? bearerToken(req) ?? (typeof req.query.token === "string" ? req.query.token : undefined);
    if (LUMA_WEBHOOK_TOKEN && !secretsMatch(given, LUMA_WEBHOOK_TOKEN))
      return res.status(403).send({ success: false });

    console.log("luma webhook", req.body?.type);
    syncSoon();
    res.send({ success: true });
  })

  // Dashboard: the calendar, subscribed groups, last sync and a preview of each upcoming announcement
  app.get("/api/status", requireAdmin, async (req, res) => {
    const state = getState();
    const rooms = Object.entries(state.rooms).map(([roomId, room]) => ({
      roomId, subscribedAt: room.subscribedAt, announced: Object.keys(room.events).length
    }));

    try {
      const [calendar, events] = await Promise.all([getCalendar(), listUpcomingEvents()]);
      const upcoming = events.slice(0, 20).map(event => ({
        id: event.id, name: event.name, visibility: event.visibility, shared: isShareable(event), preview: newEventMessage(event)
      }));

      res.send({ calendar: calendar.name, rooms, lastSync, pollMinutes, upcoming });
    }
    catch (err) {
      res.send({ rooms, lastSync, pollMinutes, error: String(err) });
    }
  })

  app.post("/api/sync", requireAdmin, async (req, res) => {
    res.send(await runSync());
  })

  app.listen(port);
  console.log(`Luma tool listening on port ${port}, registered at ${url}, syncing every ${pollMinutes} minutes`);
  if (!process.env.ADMIN_TOKEN) console.log("ADMIN_TOKEN is not set, so the dashboard API (/api/status, /api/sync) is disabled");

  setInterval(runSync, pollMinutes * 60 * 1000);
  runSync();
};

generateRegistrationFile();
start();
