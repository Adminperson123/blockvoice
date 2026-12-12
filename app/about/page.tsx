import type { Metadata } from "next";

export const metadata: Metadata = { title: "About BlockVoice" };

export default function About() {
  return (
    <main>
      <header>
        <strong>BlockVoice</strong>
        <span>
          <a href="/">Open the app</a>
        </span>
      </header>
      <h1>One photo. The city hears it. Everyone sees how long it takes.</h1>
      <p>
        BlockVoice lets a resident report a pothole, graffiti or dumping with one photo. The report goes to
        the city and stays on a public feed until someone confirms it is fixed.
      </p>
      <h2>How it works</h2>
      <ol>
        <li>Take one photo. Your phone adds the location.</li>
        <li>Claude names the problem from the picture. Tavily finds the city&apos;s own reporting page.</li>
        <li>BlockVoice writes the email to the city&apos;s 311 desk and files the photo and place in a shared database.</li>
        <li>Volunteer reporters check open reports and earn points. Two reporters, or the original one, must agree before a report shows as fixed.</li>
      </ol>
      <h2>Red, yellow, green</h2>
      <p>
        Each open report is measured against the goal the city itself publishes for that kind of problem.
        Green is within the goal. Yellow has used more than half of it. Red is past it. The longest open
        report is always at the top.
      </p>
      <h2>Put it on your iPhone</h2>
      <ol>
        <li>Open build-event-starter.vercel.app in Safari.</li>
        <li>Tap the Share button, then Add to Home Screen.</li>
        <li>Tap Add. BlockVoice now opens from its own icon, full screen, like an app.</li>
      </ol>
      <p>On Android, open the same address in Chrome and choose Add to Home screen from the menu.</p>
      <p>
        <a href="/">Open BlockVoice</a>
      </p>
      <footer>
        For non-emergency issues only. Call 911 in an emergency. BlockVoice is an independent tool, not a
        city service. Reports marked Demo are examples, not real reports.
      </footer>
    </main>
  );
}
