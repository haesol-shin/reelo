import { readFileSync } from 'node:fs';
import { join } from 'node:path';

interface TokenSource {
  color: { palette: Record<string, string>; roles: Record<string, string> };
}

const source = JSON.parse(
  readFileSync(join(process.cwd(), '..', 'design', 'tokens', 'tokens.json'), 'utf8'),
) as TokenSource;

/** The computed `rgb(r, g, b)` string of a colour role, so a test never repeats a palette value. */
export function roleRgb(role: string): string {
  const hex = source.color.palette[source.color.roles[role] ?? ''];
  if (hex === undefined) throw new Error(`unknown colour role: ${role}`);
  const [red, green, blue] = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16));
  return `rgb(${red}, ${green}, ${blue})`;
}
