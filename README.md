# i am too lazy to think of a name

A deliberately terrible-looking Secret Santa site for a class. The organizer creates a draw, shares one class link, and sends each classmate a private access code.

## Run locally

Requires Node.js 22.13 or newer.

```sh
npm run install:ci
npm run dev
```

## Hosting

This app uses a Cloudflare Worker and D1 database for creating draws and revealing assignments. GitHub Pages only serves static files, so turning Pages on by itself will not run the draw API or keep assignments private. Deploy it on a Worker-compatible host with the D1 binding configured.
