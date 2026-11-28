import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CardLinks from '../app/components/cards/CardLinks';
import { buildPublicCardVCard } from '../lib/contacts/vcf';

const card = { displayName: 'Ada', instagram: 'ada.builds', links: [{ label: 'Demo & docs', url: 'https://example.com/demo?a=1&b=2' }] };

describe('published card links', () => {
  it('exports the selected published bio as a vCard note without accepting private note fields', () => {
    const vcf = buildPublicCardVCard({ ...card, headline: 'Event bio, with\na second line', note: 'Private note' } as typeof card & {headline:string});
    expect(vcf).toContain('NOTE:Event bio\\, with\\na second line');
    expect(vcf).not.toContain('Private note');
  });
  it('renders the Instagram profile and named links as safe external actions', () => {
    const html = renderToStaticMarkup(createElement(CardLinks, { card }));
    expect(html).toContain('href="https://www.instagram.com/ada.builds/"');
    expect(html).toContain('Instagram');
    expect(html).toContain('href="https://example.com/demo?a=1&amp;b=2"');
    expect(html).toContain('Demo &amp; docs');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('drops unsafe URLs even when passed an old unsanitized card', () => {
    const html = renderToStaticMarkup(createElement(CardLinks, { card: { displayName: 'Ada', instagram: 'javascript:alert(1)',
      links: [{ label: '<script>not markup</script>', url: 'javascript:alert(1)' }] } }));
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<script>');
  });

  it('renders a chosen label as text rather than executable markup', () => {
    const html = renderToStaticMarkup(createElement(CardLinks, { card: { displayName: 'Ada',
      links: [{ label: '<img src=x onerror=alert(1)>', url: 'https://example.com/' }] } }));
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img');
  });

  it('includes Instagram and every named URL in the public vCard', () => {
    const vcf = buildPublicCardVCard(card).replace(/\r\n /g, '');
    expect(vcf).toContain('URL:https://www.instagram.com/ada.builds/');
    expect(vcf).toContain('URL:https://example.com/demo?a=1&b=2');
    expect(vcf).not.toContain('TEL');
  });

  it('appends the canonical base card URL when exporting an event introduction', () => {
    const vcf = buildPublicCardVCard(card, 'https://pulseblr.example/c/AbCdEfGhIjKlMnOpQrSt_9?event=EventContextTokenAbC_9').replace(/\r\n /g, '');
    expect(vcf).toContain('URL:https://pulseblr.example/c/AbCdEfGhIjKlMnOpQrSt_9\r\n');
    expect(vcf).not.toContain('?event=');
  });
});
