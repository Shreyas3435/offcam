<p align="center"><img src=".github/banner.svg" width="100%" alt="Offcam: notes being sorted into Plan, Deals and Money"></p>

# Offcam

**Everything a creator does off camera.** Paste a brand's message, an idea, or something you bought. The AI sorts it into your plan, your deals or your money, and you say yes or no.

> [!IMPORTANT]
> **You're welcome to read this code. To run, copy, change or share it, [ask me first](https://github.com/Shreyas3435/offcam/issues/new?title=Permission%20request&body=Who%20I%20am%3A%0A%0AWhat%20I%20want%20to%20use%3A%0A%0AWhat%20for%3A%0A).** It is not open source.

## What would you do?

A brand writes: *"20k for one reel. We'd like to use it in our ads too, and please don't work with similar brands."*

<details>
<summary><b>What's hiding in that message?</b></summary>

- **"Use it in our ads"** has no end date, so it could mean forever.
- **"Similar brands"** names nobody and no time limit. You could be turning down work for months.
- **When you get paid** isn't mentioned at all.

Offcam is built to spot traps like these, draft a reply that asks about them, and add the deal and its deadline once you say yes.
</details>

```mermaid
flowchart LR
    A["Paste anything"] --> B["AI sorts it"] --> Q{"You say yes?"}
    Q -->|yes| P["Plan"] & D["Deals"] & M["Money"]
    Q -->|no| X["Nothing is saved"]
```

![The Today page](docs/today.png)

The people and brands in the picture are invented.

## What it does

- **Today:** the week as a call sheet, with hours booked against the hours you said you can work, and a list of what needs you.
- **Content:** idea to posted. Writes a script, then different text for each platform, within each one's limits. Paid work is always labelled `#ad`.
- **Deals:** spots traps in a brand's message, drafts the reply, makes the invoice, tracks who is late and writes the reminder.
- **Money:** what is free to use after tax is set aside, how long it lasts, and whether you can afford that camera. All sums are done in code, never by the AI.
- **Channels:** followers and latest posts from Instagram, YouTube and Telegram in one place, and posting to them.
- **You:** a page for brands with your reach, work and rates.

The AI only suggests. Nothing is saved until you approve it, and nothing is posted unless you press the button or switch on automatic posting for that piece.

## Run it, once you have permission

You need Node 22.13 or newer. There is nothing to install.

```sh
git clone https://github.com/Shreyas3435/offcam && cd offcam
cp .env.example .env    # add your AI key and model
npm start               # http://localhost:4600
```

It works without an AI key too, minus the AI. Your data is one SQLite file in `data/`. Back up that whole folder, since it also holds the key that unlocks your saved platform tokens.

To reach it from your phone, set `HOST`, `OFFCAM_PASSWORD` and `PUBLIC_URL`, and put it behind HTTPS. With Docker: `docker build -t offcam . && docker run --env-file .env -p 4600:4600 -v offcam:/data offcam`. It needs a server with a disk that lasts, so serverless hosts such as Vercel won't work.

## Connect your platforms

| Platform | What you need |
|---|---|
| Telegram | A bot from [@BotFather](https://t.me/BotFather), added to your channel as an admin |
| Instagram | A Business or Creator account and a [Meta developer app](https://developers.facebook.com/docs/instagram-platform). Add your account to the app as an Instagram Tester, generate a token with `instagram_business_basic` and `instagram_business_content_publish`, and paste it into Offcam. Posting needs `PUBLIC_URL`, because Instagram fetches the file from you |
| YouTube | A Google Cloud project with the YouTube Data API on and a web OAuth client whose redirect is `<your address>/connect/youtube/callback`. Put its ID and secret in `.env` |
| TikTok, X, LinkedIn | No connection. Offcam writes the text, you copy it and open the app |

This is for **your own** accounts. Meta and Google both require a review before an app can post for other people.

## Limits

- One creator per install. There are no accounts or teams.
- Posting is tested against stand-ins for Instagram, YouTube and Telegram, not yet the real services. Try it with something you don't mind being public.
- Tax figures use the rates you type in. They are a budget, not tax advice.
- What you paste, plus a summary of your plan, deals and money, goes to the AI service you choose. Use a local model if you want it to stay on your computer.

## For developers

`npm test` runs everything. `shared/` holds the data model, the sums and the AI prompts, `server/` the API and platforms, `web/` the page. No dependencies, no build step.

## Want to use it?

Ask, and tell me what you have in mind.

- [Open a permission request](https://github.com/Shreyas3435/offcam/issues/new?title=Permission%20request&body=Who%20I%20am%3A%0A%0AWhat%20I%20want%20to%20use%3A%0A%0AWhat%20for%3A%0A) (public, with the questions filled in)
- Email [shreyass3435@gmail.com](mailto:shreyass3435@gmail.com) if you'd rather keep it private

Please wait for a yes before you use anything. The full terms are in [LICENSE](LICENSE).

The Archivo font in `web/` keeps its own licence (OFL).
