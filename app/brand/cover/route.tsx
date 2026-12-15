import BengaluruPassArt from '../../components/BengaluruPassArt';
import { ImageResponse } from 'next/og';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Generate once per build. This is the homepage artwork, independent of event and member data.
export const dynamic = 'force-static';

// next/og can't resolve globals.css. Mirror Midnight Jade's paper, ink, accent and accent ink.
const paper = '#0B0D0E';
const ink = '#EFF5F1';
const jade = '#A5E8BF';
const print = '#0B2218';

function BengaluruPass() {
  return (
    <div
      style={{
        position: 'absolute', top: 91, right: 102, width: 320, height: 448,
        display: 'flex', transform: 'rotate(10deg)', color: print,
      }}
    >
      <BengaluruPassArt />
      <div style={{ position: 'absolute', left: 28, top: 15, fontSize: 20, letterSpacing: 3 }}>BENGALURU</div>
      <div style={{ position: 'absolute', left: 70, top: 41, fontSize: 99, letterSpacing: -5 }}>BLR</div>
    </div>
  );
}

export async function GET() {
  const icon = await readFile(join(process.cwd(), 'public', 'icon-192.svg'), 'base64');
  return new ImageResponse(
    (
      <div
        style={{
          display: 'flex', flexDirection: 'column', width: '100%', height: '100%',
          backgroundColor: paper, color: ink, padding: '74px 76px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 15, fontSize: 43, letterSpacing: -2 }}>
          {/* next/og embeds the shipped launcher mark directly in the rendered PNG. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/svg+xml;base64,${icon}`} width={54} height={54} alt="" style={{ borderRadius: 14 }} />
          PulseBLR
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 77, fontSize: 95, letterSpacing: -4, lineHeight: 1.05 }}>
          <div>Bengaluru</div>
          <div>tech events.</div>
          <div style={{ color: jade, fontSize: 83, marginTop: 12 }}>Real connections.</div>
        </div>
        <BengaluruPass />
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
