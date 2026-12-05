'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="frame gate"><div className="panel flow" role="alert">
    <h1>Something went wrong</h1><button type="button" onClick={reset}>Try again</button>
  </div></main>;
}
