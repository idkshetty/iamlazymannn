# i am too lazy to think of a name

A deliberately terrible-looking Secret Santa Spin Wheel built with Next.js static export for GitHub Pages and live Firebase Realtime Database synchronization.

- Smash **CLICK TO START** to reach the wheel.
- Type your exact name from the wheel and spin once to get a live random untaken Secret Santa match.
- All 16 names remain visible on the wheel at all times; already-taken recipients are skipped automatically across all devices.
- Includes a global Firebase RTDB IP lock + local browser persistence (`localStorage`, `IndexedDB`, and cookies) and a live `X / 16` spin counter.

## Firebase Realtime Database Rules

Make sure your Firebase Realtime Database Rules allow reading and writing `secretSantaWheel`:

```json
{
  "rules": {
    "secretSantaWheel": {
      ".read": true,
      ".write": true
    }
  }
}
```

## Run locally

Requires Node.js 22.13 or newer.

```sh
npm install
npm run dev
```

## Run tests & static build

```sh
npm test
npm run lint
npm run build
```

## GitHub Pages Deployment

Pushing to `main` triggers `.github/workflows/deploy.yml` to build the static export (`./out`) and deploy to GitHub Pages.

In the repository on GitHub, make sure **Settings → Pages → Build and deployment → Source** is set to **GitHub Actions**.

Live URL: `https://idkshetty.github.io/iamlazymannn/`
