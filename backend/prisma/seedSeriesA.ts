// seedSeriesA.ts — series mẫu s1 → s5 (tên và metadata hoàn toàn hư cấu, đồng bộ với frontend/src/mocks/movies.ts)
import type { SeriesSeed } from "./seedTypes";

export const SERIES_A: SeriesSeed[] = [
  {
    id: "s1", title: "Signal from Pinewood", overview: "When a boy disappears along an isolated forest road in 1984, his tight-knit town uncovers secret underground telemetry tests, an alternate shadow realm, and a mysterious runaway child.", poster: "p10", genres: ["Drama", "Horror", "SciFi"], releaseYear: 2016, director: "The Harlow Brothers", cast: [{ name: "Clara Whitmore", role: "Nine" }, { name: "Leo Prescott", role: "Milo Carter" }], voteAverage: 8.7, popularity: 94.2, featured: true, mode: "LOCKED", preset: 1, unlockHours: 24, seasons: [
      { id: "ss1", no: 1, title: "Season 1", mode: "FREE", preset: 1, unlockHours: 24, episodes: [
        { id: "ep1", no: 1, title: "The Boy Who Vanished", overview: "Biking home from a friend's basement on a stormy evening, young Toby witnesses something impossible near the old radar fence.", thumb: "p10", minutes: 49, setting: "SEASON" },
        { id: "ep2", no: 2, title: "Static on Cedar Lane", overview: "Milo and his friends shelter a frightened girl discovered in the rain-soaked woods while searching for clues to Toby's disappearance.", thumb: "p11", minutes: 46, setting: "SEASON" },
        { id: "ep3", no: 3, title: "Lanterns in the Fog", overview: "A frantic mother hears a familiar voice pulsing through her hallway lights as investigators close in on the restricted research perimeter.", thumb: "p12", minutes: 50, setting: "SEASON" },
      ] },
      { id: "ss2", no: 2, title: "Season 2", mode: "LOCKED", preset: 1, unlockHours: 24, episodes: [
        { id: "ep4", no: 1, title: "ARCADE ZERO", overview: "A year later, a sharp-tongued newcomer tops the local arcade leaderboard while Toby begins experiencing chilling visions of an ash-covered sky.", thumb: "p13", minutes: 48, setting: "SEASON" },
        { id: "ep5", no: 2, title: "Masquerade at Dusk", overview: "Nine follows a breadcrumb trail into her forgotten past as subterranean tremors awaken beneath Pinewood Station.", thumb: "p14", minutes: 56, setting: "OVERRIDE", mode: "LOCKED", preset: 2, unlockHours: 48 },
      ] },
    ],
  },
  {
    id: "s2", title: "Alchemist of Mesa", overview: "After receiving a devastating medical diagnosis, a mild-mannered desert town chemistry instructor descends into an illicit underground empire to leave his family financially secure.", poster: "p15", genres: ["Crime", "Drama", "Thriller"], releaseYear: 2008, director: "Vincent Calderon", cast: [{ name: "Arthur Brennan", role: "Warren Hale" }, { name: "Kyle Donovan", role: "Ricky Vance" }], voteAverage: 9.5, popularity: 97.1, mode: "LOCKED", preset: 2, unlockHours: 48, seasons: [
      { id: "ss3", no: 1, title: "Season 1", mode: "LOCKED", preset: 2, unlockHours: 48, episodes: [
        { id: "ep6", no: 1, title: "Catalyst", overview: "Facing mounting hospital bills, Warren Hale reaches out to a reckless former student to launch a covert mobile lab in the New Mexico badlands.", thumb: "p15", minutes: 58, setting: "OVERRIDE", mode: "FREE" },
        { id: "ep7", no: 2, title: "Residue", overview: "After a botched desert deal, Warren and Ricky scramble to erase the evidence before local detectives connect the dots.", thumb: "p16", minutes: 48, setting: "SEASON" },
      ] },
    ],
  },
  {
    id: "s3", title: "Chronicles of the Ashen Crown", overview: "Nine rival noble houses scheme for dominion over the fractured continent of Valenmore while a frostbound legion stirs beyond the northern glaciers.", poster: "p17", genres: ["Action", "Adventure", "Drama", "Fantasy"], releaseYear: 2011, director: "David Mercer", cast: [{ name: "Freya Thornton", role: "Aurelia Valen" }, { name: "Rowan Kendrick", role: "Alden Frost" }], voteAverage: 9.2, popularity: 98.6, featured: true, mode: "LOCKED", preset: 2, unlockHours: 72, seasons: [
      { id: "ss4", no: 1, title: "Season 1", mode: "LOCKED", preset: 2, unlockHours: 72, episodes: [
        { id: "ep8", no: 1, title: "The First Frost", overview: "Lord Edric of the Northern Keep weighs loyalty to his household against an urgent summons from the capital's embattled monarch.", thumb: "p17", minutes: 62, setting: "OVERRIDE", mode: "FREE" },
        { id: "ep9", no: 2, title: "The High Causeway", overview: "Edric rides south with his daughters, Alden departs for the glacial frontier, and an exiled princess adapts to life among nomadic riders.", thumb: "p18", minutes: 56, setting: "SEASON" },
      ] },
    ],
  },
  {
    id: "s4", title: "Glass Arena", overview: "Hundreds of debt-ridden contestants accept an enigmatic invitation to compete in childhood playground trials on a secret island—where elimination carries a lethal price.", poster: "ms72", genres: ["Action", "Drama", "Thriller"], releaseYear: 2021, director: "Kang Dae-hyun", cast: [{ name: "Yoon Tae-sung", role: "Seo Min-jae" }], voteAverage: 8.0, popularity: 93.5, mode: "LOCKED", preset: 1, unlockHours: 24, seasons: [
      { id: "ss5", no: 1, title: "Season 1", mode: "LOCKED", preset: 1, unlockHours: 24, episodes: [
        { id: "ep10", no: 1, title: "Freeze Tag", overview: "Drowning in debt, Min-jae enters a mysterious high-stakes tournament only to discover the first simple playground challenge is terrifyingly real.", thumb: "ms72", minutes: 60, setting: "OVERRIDE", mode: "FREE" },
        { id: "ep11", no: 2, title: "The Vote", overview: "Shaken survivors awaken inside a vast steel dormitory and argue fiercely over whether to abandon the prize pool or risk another round.", thumb: "ms73", minutes: 63, setting: "SEASON" },
      ] },
    ],
  },
  {
    id: "s5", title: "Vault of Madrid", overview: "A meticulous strategist known only as The Architect recruits eight specialists with nothing to lose to execute an audacious multi-day occupation of a national mint.", poster: "ms74", genres: ["Action", "Crime", "Drama", "Thriller"], releaseYear: 2017, director: "Mateo Serrano", cast: [{ name: "Javier Morales", role: "The Architect" }], voteAverage: 8.2, popularity: 88.9, mode: "FREE", preset: 1, unlockHours: 24, seasons: [
      { id: "ss6", no: 1, title: "Part 1", mode: "FREE", preset: 1, unlockHours: 24, episodes: [
        { id: "ep12", no: 1, title: "Blueprint", overview: "After months of isolated rehearsals in a countryside estate, The Architect's masked crew initiates phase one of the greatest heist in European history.", thumb: "ms74", minutes: 53, setting: "SEASON" },
      ] },
    ],
  },
];
