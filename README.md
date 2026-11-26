# Perfect Pixel Workshop

Create a new Lovable project from https://github.com/Dilshan0729/perfect-pixel-workshop

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/dcade2f0-adaf-455b-9c36-fad26313bed1).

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

Niko Brain can call Gemini directly from the browser when `VITE_GEMINI_API_KEY` is configured.
Vite exposes this key in the client bundle, so restrict it to the app's allowed origins and the
Gemini API, and set appropriate quotas. Without a key or when Gemini is rate-limited, Niko uses a
deterministic operational fallback.
