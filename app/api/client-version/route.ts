import { version } from '../../../package.json';

export function GET() {
  return Response.json({ version }, { headers: { 'Cache-Control': 'no-store' } });
}
