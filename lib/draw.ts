// Rejection sampling over Fisher–Yates gives every valid derangement equal odds.
export function randomBelow(max: number): number {
  const limit = 0x100000000 - (0x100000000 % max);
  let value: number;
  do { value = crypto.getRandomValues(new Uint32Array(1))[0]; } while (value >= limit);
  return value % max;
}
export function drawNames(count: number): number[] {
  if (!Number.isInteger(count) || count < 3 || count > 100) throw new Error("Add between 3 and 100 classmates.");
  let result: number[];
  do {
    result = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
      const j = randomBelow(i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
  } while (result.some((recipient, giver) => recipient === giver));
  return result;
}
export type ExchangeInput = { title: string; budget: string; exchangeDate: string; note: string; names: string[] };
export function validateExchange(input: unknown): ExchangeInput {
  if (!input || typeof input !== "object") throw new Error("That form looks a little empty.");
  const data = input as Record<string, unknown>;
  const clean = (value: unknown, max: number) => {
    if (typeof value !== "string") throw new Error("Please check the exchange details.");
    const result = value.trim().normalize("NFC");
    if (result.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(result)) throw new Error("One of those details is too long or contains invalid characters.");
    return result;
  };
  const title = clean(data.title, 80), budget = clean(data.budget, 60), exchangeDate = clean(data.exchangeDate, 10), note = clean(data.note, 500);
  if (!title) throw new Error("Give your exchange a name.");
  if (!budget) throw new Error("Set a gift budget (or write ‘No limit’).");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exchangeDate) || Number.isNaN(Date.parse(exchangeDate)) || new Date(exchangeDate).toISOString().slice(0, 10) !== exchangeDate) throw new Error("Pick a valid gift exchange date.");
  if (!Array.isArray(data.names) || data.names.length < 3 || data.names.length > 100) throw new Error("Add between 3 and 100 classmates.");
  const names = data.names.map(name => clean(name, 60));
  if (names.some(name => !name)) throw new Error("Every classmate needs a name.");
  if (new Set(names.map(name => name.toLowerCase())).size !== names.length) throw new Error("Two names match. Add a surname or initial so everyone is unique.");
  return { title, budget, exchangeDate, note, names };
}
