import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runTool } from '@/lib/mcp/handlers';
import type { McpIdentity } from '@/lib/mcp/identity';
import { JSON_RPC_ERRORS } from '@/lib/mcp/protocol';

const { getGuestPicks, find, findOne, count, connect } = vi.hoisted(() => ({
  getGuestPicks: vi.fn(), find: vi.fn(), findOne: vi.fn(), count: vi.fn(), connect: vi.fn(),
}));
vi.mock('@/lib/guest-preview/picks', () => ({ getGuestPicks }));
vi.mock('@/lib/mongodb', () => ({ default: connect }));
vi.mock('@/lib/models/Event', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/models/Event')>(),
  default: { find, findOne, countDocuments: count },
}));

const member: McpIdentity = { userId: 'reader', tokenId: 'token', scope: 'read', label: 'test' };
const rows = Array.from({ length: 8 }, (_, index) => ({
  _id: String(index + 1).padStart(24, '0'), title: 'Engineering ' + index,
  startDateTime: '2028-02-01T09:00:00.000Z', area: 'Koramangala', format: 'offline',
  sourceUrl: 'https://external.example/source', applyLink: 'https://external.example/register',
  onlineLink: 'https://external.example/join', description: 'Full details',
}));

function listQuery() {
  const query = {
    where: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
    sort: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(rows),
  };
  find.mockReturnValue(query);
  return query;
}

beforeEach(() => {
  vi.resetAllMocks();
  getGuestPicks.mockResolvedValue(rows.slice(0, 6));
});

describe('anonymous MCP event discovery', () => {
  it.each([
    ['search_events', { query: 'Engineering', limit: 50 }],
    ['events_near', { area: ['Koramangala'], limit: 50 }],
  ] as const)('%s only filters the shared six picks and never returns outbound links', async (name, args) => {
    const query = listQuery();
    query.lean.mockResolvedValueOnce(rows.slice(0, 6));
    const result = await runTool(name, args, null);
    expect(getGuestPicks).toHaveBeenCalledWith();
    expect(query.where).toHaveBeenCalledWith('_id');
    expect(query.in).toHaveBeenCalledWith(rows.slice(0, 6).map(row => row._id));
    expect(query.select).toHaveBeenCalledWith('_id');
    expect(query.limit).toHaveBeenCalledWith(6);
    expect(count).not.toHaveBeenCalled();
    expect(result).toMatchObject({ result: { structuredContent: { preview: true, returned: 6, totalMatching: 6 } } });
    const answer = JSON.stringify(result);
    expect(answer).toContain('/events/' + rows[0]._id);
    expect(answer).not.toMatch(/external\.example|sourceUrl|registerUrl|applyLink|onlineLink|Full details/);
  });

  it('does not fill a quiet area with events from the rest of the directory', async () => {
    listQuery().lean.mockResolvedValueOnce([]);
    const result = await runTool('events_near', { area: ['Indiranagar'] }, null);
    expect(result).toMatchObject({ result: { structuredContent: { returned: 0, events: [], totalMatching: 0 } } });
  });

  it('requires a member token for detail before any lookup', async () => {
    const args = { id: rows[0]._id };
    expect(await runTool('get_event', args, null)).toMatchObject({ error: { code: JSON_RPC_ERRORS.unauthorized } });
    expect(findOne).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    findOne.mockReturnValue({ select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(rows[0]) });
    expect(await runTool('get_event', args, member)).toMatchObject({
      result: { structuredContent: { event: { registerUrl: rows[0].applyLink, description: rows[0].description } } },
    });
  });

  it('keeps the full public corpus available to members without querying their private events', async () => {
    listQuery();
    count.mockResolvedValue(8);
    const result = await runTool('search_events', {}, member);
    expect(getGuestPicks).not.toHaveBeenCalled();
    expect(JSON.stringify(find.mock.calls)).not.toContain('reader');
    expect(result).toMatchObject({ result: { structuredContent: { returned: 8, totalMatching: 8 } } });
  });
});
