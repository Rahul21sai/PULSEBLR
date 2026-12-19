# PulseBLR · Bengaluru tech events and networking

Discover engineering events in Bengaluru, exchange a card at the venue, and find the people you met afterwards. PulseBLR runs on the web and includes an Android Trusted Web Activity build.

[Explore PulseBLR](https://pulseblr-u9f1.vercel.app/) · [Preview this week’s picks](https://pulseblr-u9f1.vercel.app/digest) · [Companies for members](https://pulseblr-u9f1.vercel.app/companies)

[Branch review and release notes](docs/launch-review.md) · [Android build](docs/android-twa.md) · [Play submission](docs/play-store-submission.md)

![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-green?logo=mongodb)
![PWA](https://img.shields.io/badge/PWA-Enabled-purple)

## Discover events. Meet people. Build relationships.

[Watch the 30-second tour](https://pulseblr-u9f1.vercel.app/demo/pulseblr.mp4) · [Meet the builder and send feedback](https://pulseblr-u9f1.vercel.app/about)

<p>
  <img src="public/demo/tracker.webp" alt="Tracker showing a sample event agenda" width="255">
  <img src="public/demo/people.webp" alt="People showing sample contact cards with meeting context" width="255">
</p>

The tour and screenshots use fictional contact details.

## Try it in a minute

- **Preview events.** Without signing in, you can see up to six upcoming picks on the [homepage](https://pulseblr-u9f1.vercel.app/) or [Events](https://pulseblr-u9f1.vercel.app/events). The [weekly digest](https://pulseblr-u9f1.vercel.app/digest) previews up to six picks for the next seven days.
- **Find an event.** Sign in with Google to search the full directory, browse companies, read the full digest and open event details. Follow the organiser’s registration link or save the event to plan your calendar.
- **Ask Pulse.** Once signed in, ask in English, “Find AI meetups this weekend.” Then try “Free only” or “In Indiranagar” to narrow the results. Each match links to an event in the PulseBLR catalogue.
- **Try a card.** Flip the sample card on the homepage and scan its QR. It contains a fictional contact and sends nothing to a member.
- **Meet someone.** Publish your own card and choose which details to share. With guest replies enabled, someone without a PulseBLR account can save your contact and send their details back to your People list.
- **Follow up.** Keep notes on who you met, the event and when to reconnect. Choose daily or weekly event emails in Settings.

## How PulseBLR works

1. **Collect.** Scheduled GitHub Actions jobs fetch community calendars, ticketing sites and organiser pages. The scrapers normalise time, venue, ticket information and source identities.
2. **Classify and merge.** PulseBLR uses Anthropic’s Claude Sonnet 5.5 to classify public listings by topic. All tagging paths share checks for promotions, cancellations and unrelated listings. The ingestion pipeline compares source IDs, dates and titles, then stores events in MongoDB. Separate dates in a recurring series stay separate.
3. **Discover.** Ask Pulse searches shared tech listings with registration still open. It sends up to ten recent questions and filters to PulseBLR without saving chat history. Standard search uses local rules. Members can opt in to send each new question to the configured Claude gateway for filter suggestions. The gateway receives no account data, earlier messages or event records. PulseBLR validates filters, selects actual listings and falls back to standard search when the model is unavailable.
4. **Keep in touch.** Signed-in members track plans and manage private contacts. A visitor can save a published contact and choose to share their own details without creating an account.

## 🚀 Quick Start

### Prerequisites
- Node.js 22 or 24 LTS
- MongoDB (Atlas free tier or local)
- Optional integrations include model-based tagging, Gmail SMTP and Resend.

### Installation

```bash
# Clone the repository
git clone https://github.com/Rahul21sai/PULSEBLR.git
cd PULSEBLR

# Install dependencies
npm ci

# Set up environment variables
cp .env.example .env.local
# Set MongoDB, auth and public support values as described in .env.example

# Start development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to see the app.

### Environment Variables

Create `.env.local`:

```env
# Required
MONGODB_URI=mongodb+srv://username:password@cluster.mongodb.net/pulseblr

# Also configure Google OAuth credentials for sign-in.
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=replace-with-a-random-secret
PULSEBLR_SUPPORT_EMAIL=support@example.com

# Optional integrations
ANTHROPIC_API_KEY=sk-ant-api03-your-key-here
# For Gmail, use a Gmail address in EMAIL_FROM and set GMAIL_APP_PASSWORD.
# For Resend, use a verified domain and RESEND_API_KEY.
RESEND_API_KEY=re_your-key-here
EMAIL_FROM="PulseBLR <digest@example.com>"
```

## 📖 Documentation

- **[SETUP.md](SETUP.md)** - Detailed setup instructions
- **[.env.example](.env.example)** - Environment variable template

## 🏗️ Tech Stack

- **Frontend**: Next.js 16, React 19, TypeScript, Tailwind CSS
- **Backend**: Next.js API Routes
- **Database**: MongoDB with Mongoose
- **Scraping**: Playwright (Luma), RSS Parser (Meetup)
- **AI** — [Claude Sonnet 5.5](https://platform.claude.com/docs/en/models/sonnet-5-5/overview) via a configurable gateway. Event tagging can fall back to NVIDIA NIM, the direct Anthropic API, then keyword rules. Requested follow-up drafts use only the gateway.
- **Email**: Gmail SMTP via Nodemailer or Resend
- **Automation**: GitHub Actions for daily scraping
- **PWA**: Service Worker, Web App Manifest

## 📁 Project Structure

```
pulseblr/
├── app/                    # Next.js app directory
│   ├── page.tsx           # Main feed
│   ├── calendar/          # Calendar view
│   ├── tracker/           # Tracker kanban
│   ├── dashboard/         # Stats dashboard
│   ├── settings/          # Settings page
│   ├── add-event/         # Manual event entry
│   └── api/               # API routes
│       ├── events/        # Event CRUD
│       ├── tracker/       # Tracker CRUD
│       ├── sources/       # Source management
│       ├── scrape/        # Scraper trigger
│       ├── notifications/ # Email digest
│       └── phase6/        # Advanced features
├── lib/
│   ├── models/            # MongoDB schemas
│   │   ├── Event.ts
│   │   ├── TrackerEntry.ts
│   │   └── Source.ts
│   ├── scrapers/          # Event scrapers
│   │   ├── meetup-rss.ts
│   │   ├── luma.ts
│   │   ├── normalizer.ts
│   │   └── ingestion.ts
│   ├── llm/               # Event tagging and provider selection
│   ├── notifications/     # Email digest system
│   └── helpers/           # Phase 6 helpers
├── public/
│   ├── manifest.json      # PWA manifest
│   ├── sw.js             # Service worker
│   └── icon-*.svg        # App icons
├── scripts/
│   ├── generate-icons.js  # Icon generator
│   └── send-digest.ts    # Manual digest trigger
└── .github/workflows/     # GitHub Actions
    ├── daily-scrape.yml
    └── daily-digest.yml
```

## 🔧 Available Scripts

```bash
# Development
npm run dev              # Start dev server
npm run build           # Build for production
npm run start           # Start production server

# Utilities
npm run scrape          # Run event scrapers manually
npm run send-digest     # Send email digest manually
node scripts/generate-icons.js  # Generate PWA icons

# Code Quality
npm run lint            # Lint code
```

## 🎨 Features in Detail

### Event discovery

The scraper combines community calendars, ticketing platforms and company event pages. It checks event titles, times, venues and source identifiers to merge cross-posts while preserving separate sessions. Both model and keyword tagging apply the same checks for non-technical listings and course promotions. Readers can also add events from personal invitations.

### Personal Tracker
- Status pipeline: New → Interested → Applied → Shortlisted → Confirmed → Attended → Skipped/Rejected
- Notes field per event
- Networking connections with LinkedIn URLs
- Follow-up reminders

### Networking Log
- Track who you met at each event
- Name, role, company, LinkedIn, context
- Follow-up date reminders
- Repeat connection detection

### Email digest

Choose daily, weekly (Monday), or off in Settings. Each issue ranks upcoming engineering events using the reader’s interests and links to the original listings. Subscribers can unsubscribe from the email.

### Dashboard Analytics
- Total events tracked
- Events attended this month
- Attendance rate
- Total connections made
- Average connections per event
- Pending follow-ups
- Target company events

## 🚢 Deployment

### Vercel (Recommended)

```bash
# Install Vercel CLI
npm install -g vercel

# Deploy
vercel

# Set environment variables in Vercel dashboard
```

### Environment Variables for Production
Set these in your deployment platform:
- `MONGODB_URI`
- `ANTHROPIC_API_KEY` (optional)
- For optional admin email, configure `EMAIL_FROM` and the matching provider credential below.
- `PULSEBLR_SUPPORT_EMAIL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, and Google OAuth credentials

### GitHub Actions
The project includes workflows for:
- Event collection scheduled for 06:17 IST
- Saved event reminders scheduled for 07:00 IST
- Subscriber digest scheduled for 08:00 IST

These times are scheduling targets. GitHub Actions can start later. The separate manual **Digest delivery check** sends one public weekly sample to `DIGEST_TEST_EMAIL`, without reading subscriber lists or changing delivery history.

Set these secrets in GitHub:
- `MONGODB_URI`
- `ANTHROPIC_API_KEY`
- For email, set `NEXTAUTH_SECRET`, `NEXTAUTH_URL` and the sender secrets below.
  Use the deployed app's signing secret and public HTTPS origin so unsubscribe links work.

#### Repair a failed subscriber digest

1. Set the sender for both digest and reminder jobs in the
   [repository's Actions secrets](https://github.com/Rahul21sai/PULSEBLR/settings/secrets/actions).
   Omit enclosing quotes. Vercel settings do not populate Actions. Choose one provider.
   - **Gmail** — Set `GMAIL_USER` to your full `@gmail.com` address. Recipients will see it.
     Enable 2-Step Verification, create a dedicated [Google app password](https://support.google.com/mail/answer/185833)
     and store the 16-character value in `GMAIL_APP_PASSWORD`. Never use your normal login password.
   - **Resend** — Set `EMAIL_FROM` to a mailbox on your own domain, such as
     `PulseBLR <digest@yourdomain.com>`. Check the exact domain's DKIM, SPF and sending status
     in [Resend Domains](https://resend.com/domains). Use a `RESEND_API_KEY` from the same account.
2. In **Daily Digest Email**, run **Verify sender only**. This authenticates to
   [Gmail SMTP](https://nodemailer.com/smtp) or reads Resend domain status without connecting to
   MongoDB, claiming a delivery or emailing anyone. If a sending-only key lacks read access,
   inspect the domain in Resend and keep the key's current permissions. Locally, run
   `node --import=tsx scripts/check-mail-sender.ts` with the same sender settings.
3. Clear **Verify sender only** and keep **dry_run** selected to check subscriber eligibility.
   Both checks leave real delivery to the next scheduled run. For an explicitly authorized
   single-account test, configure `DIGEST_TEST_EMAIL`, select **test_recipient_only** and clear
   **dry_run**. This sends real mail only to a matching opted-in account when due.

Both jobs pass `GMAIL_USER` to the app as `EMAIL_FROM` when present. Otherwise they use the
existing `EMAIL_FROM` secret. Remove `GMAIL_USER` when switching back to Resend.
Local and Vercel configuration use `EMAIL_FROM` directly. Neither job switches providers on failure.
Before retrying a failed delivery, check whether it was already accepted to avoid duplicates.

## 🤝 Contributing

This is a personal project, but suggestions and improvements are welcome!

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

## 📝 License

This project is open source and available under the MIT License.

## 🙏 Acknowledgments

- Event sources: Meetup, Luma, Hasgeek, Devfolio, Unstop
- Email delivery by Gmail SMTP or Resend

## 📧 Contact

Built by [Naga Sai Rahul Vudumula](https://github.com/Rahul21sai) in Bengaluru.

Project Link: [https://github.com/Rahul21sai/PULSEBLR](https://github.com/Rahul21sai/PULSEBLR)

---

**Made with ❤️ for the Bangalore tech community**
