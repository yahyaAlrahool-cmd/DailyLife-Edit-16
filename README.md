# Pixel Perfect Screenshot Studio

Implement exactly the screenshot and nothing else

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://pixel-perfect-screenshot-studio-07.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/249f5188-ebc3-4296-a15c-dc7db7f5a77d).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Simple mode

Simple mode runs at `/learn` (default entry), `/words`, `/grammar`, `/library`, `/progress`, `/plan`, and `/settings`, while leaving `/path`, `/session`, and `/today` untouched under **More -> Advanced path**.

### Drop in local JSON & media files

Place your own learning files in the static folders below (validated at load time with Zod, falling back automatically to offline mock data when missing):

- `public/data/words-350.json`
- `public/data/oxford-levels.json`
- `public/data/grammar-rules.json`
- `public/data/weekly-plan.json`
- `public/data/catalog.json`
- `public/data/stories/<partId>.json`
- `public/media/` (or configure `VITE_MEDIA_BASE_URL` in `.env.local` for external CDN hosting)

**Personal-use notice:** Do not commit or publish third-party copyrighted audio, book covers, or private datasets placed inside `public/data/` or `public/media/` to a public repository. Keep personal learning media local or behind private storage.

