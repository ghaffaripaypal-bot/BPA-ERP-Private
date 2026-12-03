import {getD1} from '../../../../db';
import {getSessionUser} from '../../../../db/auth';
import {parseArchiveCursor, readPersonalRequestArchive} from '../../../lib/personal-request-archive.mjs';

const headers = {'Cache-Control': 'private, no-store', Vary: 'Cookie'};

export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return Response.json({error: 'ابتدا وارد حساب شوید.'}, {status: 401, headers});

  const cursor = parseArchiveCursor(new URL(request.url).searchParams.get('cursor'));
  if (!cursor) return Response.json({error: 'صفحهٔ درخواستی معتبر نیست.'}, {status: 400, headers});
  const archive = await readPersonalRequestArchive(getD1(), user.id, cursor);
  return Response.json(archive, {headers});
}
