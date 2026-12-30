import { HeroDots } from "@/components/hero-dots";
import { HeroShades } from "@/components/hero-shades";
import { Morph, Thing } from "@/components/morph";
import { ThemeToggle } from "@/components/theme-toggle";

const AGENTS = "https://github.com/baliutkarsh2/multi_agent_qa_mark2";
const PAPER = "https://openreview.net/forum?id=StFJpkNqHl";
const BLOT = "https://blot.ubali.dev";
const CHECKPOINT = "https://usecheckpoint.dev";
const CHECKPOINT_THREAD = "https://x.com/ubali07/status/2137402197256364394";

const links = [
  { label: "github", href: "https://github.com/baliutkarsh2" },
  { label: "linkedin", href: "https://linkedin.com/in/ubali" },
  { label: "x", href: "https://x.com/ubali07" },
  { label: "résumé", href: "/utkarsh-bali-resume.pdf" },
];

export default function Home() {
  return (
    <main className="page">
      <div className="stage">
        <ThemeToggle />

        <div className="who">
          <h1>Utkarsh Bali</h1>
          <p>
            <a href={AGENTS}>building AI agents</a>{" "}
            +{" "}
            <a href={PAPER}>AI research</a>{" "}
            at Purdue
            <br />
            prev <Thing is="recurly">Recurly</Thing>, <Thing is="qualgent">QualGent</Thing> (YC X25),
            cofounded <a href={CHECKPOINT}>Checkpoint</a>
          </p>
          <ul className="links">
            {links.map((link) => (
              <li key={link.label}>
                <a href={link.href}>{link.label}</a>
              </li>
            ))}
          </ul>

          <div className="story">
            <p>
              As a kid, I drew up <Thing is="quadcopter">quadcopters</Thing>, sketched{" "}
              <Thing is="helmet">Iron Man suits</Thing>, and built <span className="whole">motor-powered</span> cars I insisted on
              calling <Thing is="jetcar">“Thrust SSC.”</Thing>
            </p>
            <p>
              In high school, I started building the apps and games I wished existed.
            </p>
            <p>
              I came to Purdue in 2023 for CS and AI, and I’ve been a research assistant since
              sophomore year, working on AI in healthcare. This year we got{" "}
              <a href={PAPER}>a paper</a> into GenAI4Health, which is a NeurIPS workshop!
            </p>
            <p>
              Somewhere in there I made WalleX, an AI wallpaper app. 3,000 people in 22 countries
              ended up using it, and it was the first thing I’d made that had real users in it.
            </p>
            <p>
              At QualGent, I built App Crawler, an AI agent that learns an Android app by using it. It
              taps through screen by screen and builds a knowledge base of how the app works. Also
              worked on the flagship QualGent AI Assistant.
            </p>
            <p>
              At Recurly, I built an automated engineering platform that takes a feature from
              requirements doc to merged code using a team of AI agents.
            </p>
            <p>
              I also cofounded <a href={CHECKPOINT}>Checkpoint</a>, to test AI agents before they went live. I really thought
              EVERYONE building agents would need it. They didn’t. It took me dozens of conversations
              and months of building to figure that out, so{" "}
              <a href={CHECKPOINT_THREAD}>I wrote about it</a>.
            </p>
            <p>
              I start my master’s at Purdue in January. I’m still building agents, still doing
              research, and still making things just because I wish they existed. Like{" "}
              <a href={BLOT}>Blot</a>, a little ink pet that lives on your screen and eats your files.
            </p>
          </div>
        </div>

        <HeroDots alt="Portrait of Utkarsh Bali">
          <HeroShades />
          <Morph />
        </HeroDots>
      </div>
    </main>
  );
}
