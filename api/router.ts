import type { VercelRequest, VercelResponse } from '@vercel/node';
import adminPipeline from './_routes/admin/pipeline.js';
import adminVisitors from './_routes/admin/visitors.js';
import agentA2a from './_routes/agent/a2a.js';
import agentBook from './_routes/agent/book.js';
import agentContext from './_routes/agent/context.js';
import agentProfile from './_routes/agent/profile.js';
import auditById from './_routes/audit/by-id.js';
import auditCrawl from './_routes/audit/crawl.js';
import auditSave from './_routes/audit/save.js';
import auditScore from './_routes/audit/score.js';
import leadsExport from './_routes/leads/export.js';
import snapshotByToken from './_routes/snapshot/by-token.js';
import snapshotRefine from './_routes/snapshot/refine.js';
import snapshotRun from './_routes/snapshot/run.js';
import snapshotUnlock from './_routes/snapshot/unlock.js';
import aiVisibility from './_routes/ai-visibility.js';
import annotate from './_routes/annotate.js';
import creaturePush from './_routes/creature-push.js';
import creature from './_routes/creature.js';
import deucePush from './_routes/deuce-push.js';
import deuce from './_routes/deuce.js';
import guestbook from './_routes/guestbook.js';
import hits from './_routes/hits.js';
import indexStats from './_routes/index-stats.js';
import oliver from './_routes/oliver.js';
import playlist from './_routes/playlist.js';
import seen from './_routes/seen.js';
import track from './_routes/track.js';

type RouteHandler = (req: VercelRequest, res: VercelResponse) => unknown | Promise<unknown>;

const STATIC_ROUTES: Record<string, RouteHandler> = {
  'admin/pipeline': adminPipeline,
  'admin/visitors': adminVisitors,
  'agent/a2a': agentA2a,
  'agent/book': agentBook,
  'agent/context': agentContext,
  'agent/profile': agentProfile,
  'audit/crawl': auditCrawl,
  'audit/save': auditSave,
  'audit/score': auditScore,
  'leads/export': leadsExport,
  'snapshot/by-token': snapshotByToken,
  'snapshot/refine': snapshotRefine,
  'snapshot/run': snapshotRun,
  'snapshot/unlock': snapshotUnlock,
  'ai-visibility': aiVisibility,
  annotate,
  'creature-push': creaturePush,
  creature,
  'deuce-push': deucePush,
  deuce,
  guestbook,
  hits,
  'index-stats': indexStats,
  oliver,
  playlist,
  seen,
  track,
};

function resolveRoute(req: VercelRequest): string {
  const param = req.query.__route;
  if (typeof param === 'string' && param.length > 0) {
    return param.replace(/^\/+|\/+$/g, '');
  }
  if (Array.isArray(param) && param.length > 0) {
    return param.join('/').replace(/^\/+|\/+$/g, '');
  }
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  return path.replace(/^\/api\/?/, '').replace(/\/+$/, '');
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const route = resolveRoute(req);
  const direct = STATIC_ROUTES[route];
  if (direct) {
    return direct(req, res);
  }
  if (route.startsWith('audit/')) {
    const id = route.slice('audit/'.length);
    if (id && !id.includes('/')) {
      req.query = { ...req.query, id };
      return auditById(req, res);
    }
  }
  return res.status(404).json({ error: 'Not found' });
}
