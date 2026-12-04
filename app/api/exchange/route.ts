import { env } from "cloudflare:workers";
import { drawNames, validateExchange } from "@/lib/draw";
import { decryptInvite, encryptInvite, hashToken, isAccessCode, isToken, newAccessCode, newToken } from "@/lib/secrets";
export const dynamic = "force-dynamic";
const response = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Vary": "Origin" } });
type EventRow = { id: string; title: string; budget: string; exchange_date: string; note: string };
type PersonRow = { id: string; name: string; exchange_id: string; recipient_id: string; revealed_at: number | null };
const publicEvent = (event: EventRow) => ({ title: event.title, budget: event.budget, exchangeDate: event.exchange_date, note: event.note });
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return response({ error: "Please open your invite on this site." }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return response({ error: "Expected a JSON request." }, 415);
  try {
    if (!env.DB) return response({ error: "The gift vault is unavailable. Try again shortly." }, 503);
    const reader = request.body?.getReader();
    if (!reader) return response({ error: "Missing request." }, 400);
    const chunks: Uint8Array[] = []; let length = 0;
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      length += value.length;
      if (length > 24000) { await reader.cancel(); return response({ error: "That request is too large." }, 413); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    let body: Record<string, unknown>;
    try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return response({ error: "Invalid request." }, 400); }
    if (!body || typeof body !== "object") return response({ error: "Invalid request." }, 400);
    if (body.action === "create") {
      let data;
      try { data = validateExchange(body); } catch (error) { return response({ error: (error as Error).message }, 400); }
      const id = crypto.randomUUID(), adminToken = newToken(), adminHash = await hashToken(adminToken);
      const assignments = drawNames(data.names.length);
      const people = await Promise.all(data.names.map(async name => {
        const code = newAccessCode();
        return { id: crypto.randomUUID(), name, tokenHash: await hashToken(code), encryptedToken: await encryptInvite(code, adminToken) };
      }));
      const statements = [env.DB.prepare("INSERT INTO exchanges (id, title, budget, exchange_date, note, admin_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, data.title, data.budget, data.exchangeDate, data.note, adminHash, Date.now())];
      people.forEach((person, index) => statements.push(env.DB!.prepare("INSERT INTO participants (id, exchange_id, name, token_hash, encrypted_token, recipient_id) VALUES (?, ?, ?, ?, ?, ?)").bind(person.id, id, person.name, person.tokenHash, person.encryptedToken, people[assignments[index]].id)));
      // D1 batch commits the event and every assignment atomically.
      await env.DB.batch(statements);
      return response({ adminToken, joinId: id }, 201);
    }
    if (body.action === "join") {
      if (typeof body.exchangeId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.exchangeId)) return response({ error: "That class link is incomplete. Ask the organizer to resend it." }, 400);
      if (typeof body.name !== "string") return response({ error: "Enter your name from the class list." }, 400);
      const name = body.name.trim().normalize("NFC");
      if (!name || name.length > 60 || /[\u0000-\u001f]/u.test(name)) return response({ error: "Enter your name exactly as it appears on the class list." }, 400);
      if (!isAccessCode(body.code)) return response({ error: "Enter the private code your organizer sent you." }, 401);
      const participant = await env.DB.prepare("SELECT id, name, exchange_id, recipient_id, revealed_at FROM participants WHERE exchange_id = ? AND token_hash = ?").bind(body.exchangeId, await hashToken(body.code)).first<PersonRow>();
      // Use one generic error so a shared link cannot be used to check which names are on the roster.
      if (!participant || participant.name.toLowerCase() !== name.toLowerCase()) return response({ error: "That name and private code don’t match. Check your message from the organizer." }, 401);
      const event = await env.DB.prepare("SELECT id, title, budget, exchange_date, note FROM exchanges WHERE id = ?").bind(participant.exchange_id).first<EventRow>();
      const recipient = await env.DB.prepare("SELECT name FROM participants WHERE id = ? AND exchange_id = ?").bind(participant.recipient_id, participant.exchange_id).first<{ name: string }>();
      if (!event || !recipient) return response({ error: "Your Secret Santa could not be opened. Contact the organizer." }, 500);
      await env.DB.prepare("UPDATE participants SET revealed_at = COALESCE(revealed_at, ?) WHERE id = ?").bind(Date.now(), participant.id).run();
      return response({ name: participant.name, recipient: recipient.name, event: publicEvent(event) });
    }
    if (!isToken(body.token)) return response({ error: "That secret link is invalid. Ask your organizer for your invite." }, 401);
    const tokenHash = await hashToken(body.token);
    if (body.action === "organizer") {
      const event = await env.DB.prepare("SELECT id, title, budget, exchange_date, note FROM exchanges WHERE admin_hash = ?").bind(tokenHash).first<EventRow>();
      if (!event) return response({ error: "Organizer link not found. Check that you copied the whole link." }, 404);
      const people = await env.DB.prepare("SELECT name, encrypted_token, revealed_at FROM participants WHERE exchange_id = ? ORDER BY rowid").bind(event.id).all<{ name: string; encrypted_token: string; revealed_at: number | null }>();
      const participants = await Promise.all(people.results.map(async person => ({ name: person.name, code: await decryptInvite(person.encrypted_token, body.token as string), revealed: person.revealed_at !== null })));
      return response({ event: publicEvent(event), joinId: event.id, participants });
    }
    if (body.action !== "peek" && body.action !== "reveal") return response({ error: "Unknown action." }, 400);
    const person = await env.DB.prepare("SELECT id, name, exchange_id, recipient_id, revealed_at FROM participants WHERE token_hash = ?").bind(tokenHash).first<PersonRow>();
    if (!person) return response({ error: "Invite not found. Ask your organizer to send your link again." }, 404);
    const event = await env.DB.prepare("SELECT id, title, budget, exchange_date, note FROM exchanges WHERE id = ?").bind(person.exchange_id).first<EventRow>();
    if (!event) return response({ error: "This exchange could not be found." }, 404);
    if (body.action === "peek") return response({ name: person.name, event: publicEvent(event), revealed: person.revealed_at !== null });
    const recipient = await env.DB.prepare("SELECT name FROM participants WHERE id = ? AND exchange_id = ?").bind(person.recipient_id, person.exchange_id).first<{ name: string }>();
    if (!recipient) return response({ error: "Your assignment could not be opened. Contact the organizer." }, 500);
    await env.DB.prepare("UPDATE participants SET revealed_at = COALESCE(revealed_at, ?) WHERE id = ?").bind(Date.now(), person.id).run();
    return response({ name: person.name, recipient: recipient.name, event: publicEvent(event) });
  } catch { return response({ error: "The elves hit a snag. Please try again in a moment." }, 500); }
}
