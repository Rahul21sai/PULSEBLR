import { describe, expect, it } from 'vitest';
import { CARD_TEXT_LIMIT, parsePrintedCard } from '@/lib/scan/printed-card';

describe('printed business card review', () => {
  it('reads a name present on the card, an international phone and a LinkedIn profile', () => {
    expect(parsePrintedCard('River Labs\nAsha Rao\nasha@river.example | Mobile: +91 98765 43210\nlinkedin.com/in/asha-rao?fromQR=1')).toEqual({
      name: 'Asha Rao', company: 'River Labs', email: 'asha@river.example', phone: '+91 98765 43210',
      linkedin: 'https://www.linkedin.com/in/asha-rao', linkedinSlug: 'asha-rao',
    });
  });

  it('reads explicit labels, preserves the printed spelling and routes URLs into existing social fields', () => {
    expect(parsePrintedCard('Name: ಆನಂದ್ ಕುಮಾರ್\nCompany: River Labs\nTitle: App Engineer\nWeb: river.example\nGitHub: github.com/anand')).toEqual({
      name: 'ಆನಂದ್ ಕುಮಾರ್', company: 'River Labs', role: 'App Engineer', github: 'anand', website: 'https://river.example/',
    });
  });

  it('leaves an unknown name blank and never turns a date or a postal code into a phone', () => {
    expect(parsePrintedCard('River Labs\nProduct Designer\n29-11-2026\n560001\nhello@river.example')).toEqual({
      company: 'River Labs', role: 'Product Designer', email: 'hello@river.example',
    });
  });

  it('keeps first contact details, ignores credentials in URLs and avoids inventing an employer', () => {
    expect(parsePrintedCard('hello@sample.example\ninfo@sample.example\nhttps://someone:secret@unrelated.example\nwww.sample.example')).toEqual({
      email: 'hello@sample.example', website: 'https://www.sample.example/',
    });
  });

  it('ignores unrecognized text and limits pasted input before parsing', () => {
    expect(parsePrintedCard('')).toEqual({});
    expect(parsePrintedCard('Thank you for your visit')).toEqual({});
    expect(parsePrintedCard(' '.repeat(CARD_TEXT_LIMIT) + '\nName: Outside the limit')).toEqual({});
  });
});
