import { createClient } from 'npm:@supabase/supabase-js@2';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5';

/**
 * Gives the release workflow one-time upload links to the `app-releases` bucket.
 * The caller proves who it is with GitHub's own short-lived OIDC token, so no Supabase
 * key has to be stored in GitHub. Deploy with verify_jwt = false (GitHub signs the token).
 */
const ISSUER = 'https://token.actions.githubusercontent.com';
const AUDIENCE = 'gia-nvl-khaithua-releases';
const REPOSITORY_ID = '1508465475';
const WORKFLOW = /\/\.github\/workflows\/release-windows\.yml@refs\/(heads\/main|tags\/v[\d.]+)$/;
const FILE = /^(latest\.json|KHO-GIA-NGUYEN-LIEU-setup\.exe|v\d+\.\d+\.\d+\/[\w.-]+\.(exe|msi))$/;

const jwks = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks`));

const reply = (status: number, body: unknown) => Response.json(body, { status });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });

  try {
    const token = req.headers.get('authorization')?.replace(/^Bearer /i, '') ?? '';
    const { payload } = await jwtVerify(token, jwks, { issuer: ISSUER, audience: AUDIENCE });
    if (payload.repository_id !== REPOSITORY_ID || !WORKFLOW.test(String(payload.job_workflow_ref))) {
      return reply(403, { error: 'Not the release workflow' });
    }
  } catch {
    return reply(401, { error: 'Invalid token' });
  }

  const files: unknown = (await req.json().catch(() => null))?.files;
  if (!Array.isArray(files) || files.length === 0 || files.length > 10 || !files.every((f) => typeof f === 'string' && FILE.test(f))) {
    return reply(400, { error: 'Invalid file list' });
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const urls: Record<string, string> = {};
  for (const file of files as string[]) {
    const { data, error } = await supabase.storage.from('app-releases').createSignedUploadUrl(file, { upsert: true });
    if (error) return reply(500, { error: error.message });
    urls[file] = data.signedUrl;
  }
  return reply(200, { urls });
});
