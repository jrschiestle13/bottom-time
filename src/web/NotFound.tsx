import { Link } from "wouter";

export function NotFound() {
  return (
    <>
      <h1 className="heading">Nothing here</h1>
      <p className="notice">
        <Link href="/dives" className="button">
          Go to your dives
        </Link>
      </p>
    </>
  );
}
