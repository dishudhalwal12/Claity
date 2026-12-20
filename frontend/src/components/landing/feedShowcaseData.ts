/**
 * Real before/after pairs for the landing feed slider.
 * Before: each video's real custom clickbait thumbnail, cropped to 480x270.
 * After: a real unedited mid-video frame from the same video, cropped to 480x270.
 * All 24 images are bundled locally in frontend/public/showcase/ — zero hotlinking.
 * Pairs were verified visually via a contact sheet (see plan verification notes);
 * videoId is recorded for provenance.
 */
export interface FeedShowcaseCard {
  readonly id: string;
  readonly videoId: string;
  readonly beforeImage: string;
  readonly afterImage: string;
  readonly duration: string;
  readonly channel: string;
  readonly meta: string;
  readonly verdict: "Clickbait" | "Borderline" | "Legitimate";
  readonly risk: number;
  readonly beforeTitle: string;
  readonly afterTitle: string;
}

export const FEED_SHOWCASE_CARDS: readonly FeedShowcaseCard[] = [
  {
    id: "card-01",
    videoId: "gisdyTBMNyQ",
    beforeImage: "/showcase/card-01-before.webp",
    afterImage: "/showcase/card-01-after.webp",
    duration: "7:30",
    channel: "Tom Scott",
    meta: "8.3M views · 3 years ago",
    verdict: "Borderline",
    risk: 54,
    beforeTitle: "I thought this rotating house was impossible.",
    afterTitle: "A House That Rotates — Plumbing, Power, and All",
  },
  {
    id: "card-02",
    videoId: "91n76FDJZRQ",
    beforeImage: "/showcase/card-02-before.webp",
    afterImage: "/showcase/card-02-after.webp",
    duration: "9:40",
    channel: "SirDrifto",
    meta: "3K views · 3 years ago",
    verdict: "Clickbait",
    risk: 76,
    beforeTitle: "Flying my Open Cockpit Airplane into Windy Wyoming for the first time.",
    afterTitle: "Flying an Open-Cockpit Airplane in Windy Wyoming",
  },
  {
    id: "card-03",
    videoId: "QYh4xCbdY_8",
    beforeImage: "/showcase/card-03-before.webp",
    afterImage: "/showcase/card-03-after.webp",
    duration: "25:42",
    channel: "DEVIKA GUPTA",
    meta: "99K views · today",
    verdict: "Clickbait",
    risk: 71,
    beforeTitle: "I'm Quitting YouTube? | THIS IS TOO MUCH",
    afterTitle: "Taking a Break From Uploading",
  },
  {
    id: "card-04",
    videoId: "rn_8GXNN7_Q",
    beforeImage: "/showcase/card-04-before.webp",
    afterImage: "/showcase/card-04-after.webp",
    duration: "3:43",
    channel: "Tom Scott",
    meta: "4.2M views · 3 years ago",
    verdict: "Borderline",
    risk: 49,
    beforeTitle: "The first jungle gym was meant to hack kids' brains",
    afterTitle: "The First Jungle Gym, Designed to Teach the Fourth Dimension",
  },
  {
    id: "card-05",
    videoId: "bgR3yESAEVE",
    beforeImage: "/showcase/card-05-before.webp",
    afterImage: "/showcase/card-05-after.webp",
    duration: "10:59",
    channel: "CGP Grey",
    meta: "5.7M views · 3 years ago",
    verdict: "Legitimate",
    risk: 22,
    beforeTitle: "Can Chess, with Hexagons?",
    afterTitle: "Explaining Hexagonal Chess and Playing Against Myself",
  },
  {
    id: "card-06",
    videoId: "l4w6808wJcU",
    beforeImage: "/showcase/card-06-before.webp",
    afterImage: "/showcase/card-06-after.webp",
    duration: "18:53",
    channel: "CGP Grey",
    meta: "21M views · 3 years ago",
    verdict: "Clickbait",
    risk: 68,
    beforeTitle: "Grey Grades Every US State Flag",
    afterTitle: "Grading US State Flags",
  },
  {
    id: "card-07",
    videoId: "Mxb5NoYVPkY",
    beforeImage: "/showcase/card-07-before.webp",
    afterImage: "/showcase/card-07-after.webp",
    duration: "14:57",
    channel: "Jackson Dean",
    meta: "561K views · 2 weeks ago",
    verdict: "Clickbait",
    risk: 74,
    beforeTitle: "Let's Judge Videos That Turned Off Their Comments",
    afterTitle: "Judging Videos With Their Comments Turned Off",
  },
  {
    id: "card-08",
    videoId: "avwC-ZCYLI4",
    beforeImage: "/showcase/card-08-before.webp",
    afterImage: "/showcase/card-08-after.webp",
    duration: "4:57",
    channel: "Half as Interesting",
    meta: "2.0M views · 8 years ago",
    verdict: "Clickbait",
    risk: 79,
    beforeTitle: "Why 11 Babies Have Been Born in Antarctica",
    afterTitle: "Eleven Babies Born in Antarctica, Explained",
  },
  {
    id: "card-09",
    videoId: "zKJhPOtLXo8",
    beforeImage: "/showcase/card-09-before.webp",
    afterImage: "/showcase/card-09-after.webp",
    duration: "18:34",
    channel: "Linus Tech Tips",
    meta: "2.8M views · 3 years ago",
    verdict: "Clickbait",
    risk: 81,
    beforeTitle: "I Bought Ten of the WEIRDEST Phones EVER",
    afterTitle: "Reviewing Old Phones With Alternative Form Factors",
  },
  {
    id: "card-10",
    videoId: "wjO6OLmZB9A",
    beforeImage: "/showcase/card-10-before.webp",
    afterImage: "/showcase/card-10-after.webp",
    duration: "26:16",
    channel: "Linus Tech Tips",
    meta: "3.5M views · 3 years ago",
    verdict: "Clickbait",
    risk: 84,
    beforeTitle: "I can't believe this worked - Whole Server Room Pool Watercooling Part 3",
    afterTitle: "Cooling a Server Room With Pool Water",
  },
  {
    id: "card-11",
    videoId: "z9AmHckdDWI",
    beforeImage: "/showcase/card-11-before.webp",
    afterImage: "/showcase/card-11-after.webp",
    duration: "25:13",
    channel: "Linus Tech Tips",
    meta: "2.1M views · 3 years ago",
    verdict: "Borderline",
    risk: 58,
    beforeTitle: "How We Built the $100,000 Desk PC - Karl Jacobs Desk PC Build",
    afterTitle: "The Making of the $100,000 Desk PC Build",
  },
  {
    id: "card-12",
    videoId: "Gw7maXKA6qU",
    beforeImage: "/showcase/card-12-before.webp",
    afterImage: "/showcase/card-12-after.webp",
    duration: "27:04",
    channel: "Gamers Nexus",
    meta: "172K views · 6 months ago",
    verdict: "Clickbait",
    risk: 72,
    beforeTitle: "12VHPWR Bomb Has Been Planted | Cooler Master Fix, HAF II 500, 220mm Fans, & New Hyper 212",
    afterTitle: "Cooler Master's 12VHPWR Fix, Tested",
  },
];

export function verdictDotColor(verdict: FeedShowcaseCard["verdict"]): string {
  if (verdict === "Clickbait") return "#EF4444";
  if (verdict === "Borderline") return "#E4E4E7";
  return "#34D399";
}
