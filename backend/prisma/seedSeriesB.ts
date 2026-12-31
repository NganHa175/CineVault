// seedSeriesB.ts — series mẫu s6 → s9 (tên và metadata hoàn toàn hư cấu, đồng bộ với frontend/src/mocks/movies.ts)
import type { SeriesSeed } from "./seedTypes";

export const SERIES_B: SeriesSeed[] = [
  {
    id: "s6", title: "Crowhollow Academy", overview: "Razor-sharp and darkly deadpan, a teenage outcast transfers to a gothic boarding school for gifted misfits and unravels a century-old woodland murder mystery.", poster: "ms75", genres: ["Comedy", "Horror", "Drama"], releaseYear: 2022, director: "Edgar Thorne", cast: [{ name: "Sylvia Morales", role: "Margo Nightshade" }], voteAverage: 8.1, popularity: 91.4, mode: "LOCKED", preset: 1, unlockHours: 24,
    seasons: [
      { id: "ss7", no: 1, title: "Season 1", mode: "LOCKED", preset: 1, unlockHours: 24, episodes: [
        { id: "ep13", no: 1, title: "Bell Toll at Midnight", overview: "Expelled from her hometown high school, Margo arrives at Crowhollow Academy and wrestles with unpredictable psychic visions.", thumb: "ms75", minutes: 49, setting: "OVERRIDE", mode: "FREE" },
        { id: "ep14", no: 2, title: "Shadows in the Courtyard", overview: "Margo clashes with her relentlessly cheerful roommate while investigating strange claw marks along the campus treeline.", thumb: "ms76", minutes: 45, setting: "SEASON" },
      ] },
    ],
  },
  {
    id: "s7", title: "The Scepter & The Silk", overview: "An intimate historical drama chronicling private duty, state intrigue, and shifting political eras across the reign of a young European monarch.", poster: "ms77", genres: ["Drama", "Romance"], releaseYear: 2016, director: "Philip Sterling", cast: [{ name: "Beatrice Ashton", role: "Queen Eleanor IV" }], voteAverage: 8.6, popularity: 79.3, mode: "FREE", preset: 1, unlockHours: 24,
    seasons: [
      { id: "ss8", no: 1, title: "Season 1", mode: "FREE", preset: 1, unlockHours: 24, episodes: [
        { id: "ep15", no: 1, title: "Coronation Eve", overview: "Thrust unexpectedly onto the throne at twenty-five, a young queen balances personal devotion against the relentless demands of parliament.", thumb: "ms77", minutes: 57, setting: "SEASON" },
      ] },
    ],
  },
  {
    id: "s8", title: "Northstar Holdings", overview: "The ruthless heirs of a sprawling global news and entertainment conglomerate wage quiet boardroom warfare when their aging patriarch hints at stepping aside.", poster: "p19", genres: ["Drama", "Comedy"], releaseYear: 2018, director: "Jeremy Caldwell", cast: [{ name: "Malcolm Vance", role: "Hector Sterling" }], voteAverage: 8.8, popularity: 85.7, mode: "LOCKED", preset: 2, unlockHours: 48,
    seasons: [
      { id: "ss9", no: 1, title: "Season 1", mode: "LOCKED", preset: 2, unlockHours: 48, episodes: [
        { id: "ep16", no: 1, title: "The Toast", overview: "Billionaire founder Hector Sterling marks his 80th birthday at a family retreat, triggering frantic maneuvering over his long-delayed succession plan.", thumb: "p19", minutes: 55, setting: "OVERRIDE", mode: "FREE" },
        { id: "ep17", no: 2, title: "Hostile Takeover", overview: "A sudden medical emergency plunges the executive floor into chaos as four ambitious siblings scramble to seize the interim chair.", thumb: "p20", minutes: 54, setting: "SEASON" },
      ] },
    ],
  },
  {
    id: "s9", title: "Sporefall", overview: "Twenty years after an ecological blight collapses modern cities, a hardened smuggler is tasked with escorting a resilient teenager across a perilous, overgrown continent.", poster: "p21", genres: ["Action", "Adventure", "Drama"], releaseYear: 2023, director: "Gregory Foster", cast: [{ name: "Rafael Castillo", role: "Cole" }, { name: "Maisie Quinn", role: "Tessa" }], voteAverage: 8.7, popularity: 92.4, mode: "LOCKED", preset: 1, unlockHours: 24,
    seasons: [
      { id: "ss10", no: 1, title: "Season 1", mode: "LOCKED", preset: 1, unlockHours: 24, episodes: [
        { id: "ep18", no: 1, title: "Quarantine Gate", overview: "Smuggler Cole and his partner strike a desperate bargain to escort a fiercely guarded teen beyond the walled perimeter of a collapsing zone.", thumb: "p21", minutes: 81, setting: "OVERRIDE", mode: "FREE" },
        { id: "ep19", no: 2, title: "Overgrown", overview: "Forced off the main highway, the trio navigates a flooded museum district teeming with unseen dangers.", thumb: "p22", minutes: 58, setting: "SEASON" },
      ] },
    ],
  },
];
