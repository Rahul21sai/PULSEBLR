import { auth } from '@/auth';
import { acceptExchange, previewExchange, revokeExchange } from '@/lib/cards/exchange';
import { exchangeFailure, exchangeJson, exchangeOwner } from '@/lib/cards/exchange-http';

type Context = { params: Promise<{ token: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const session = await auth();
    const viewer = session?.user?.id ?? null;
    const expected = request.headers.get('X-PulseBLR-Owner');
    if (expected !== null && viewer !== expected) {
      return exchangeJson({ error: 'Your account changed. Reload before exchanging cards.' }, 412);
    }
    return exchangeJson(await previewExchange((await params).token, viewer));
  } catch (error) {
    return exchangeFailure(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  const gate = await exchangeOwner(request);
  if (gate.response) return gate.response;
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body) || !('accept' in body) || body.accept !== true || Object.keys(body).length !== 1) {
    return exchangeJson({ error: 'Confirm that you want to share your public card.' }, 400);
  }
  try {
    return exchangeJson(await acceptExchange((await params).token, gate.userId));
  } catch (error) {
    return exchangeFailure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  const gate = await exchangeOwner(request);
  if (gate.response) return gate.response;
  try {
    return exchangeJson(await revokeExchange((await params).token, gate.userId));
  } catch (error) {
    return exchangeFailure(error);
  }
}
