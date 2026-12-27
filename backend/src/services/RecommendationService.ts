// RecommendationService — Content-Based Movie Recommender based on:
// S. Sahu et al., "Movie Popularity and Target Audience Prediction Using the
// Content-Based Recommender System", IEEE Access, Vol. 10, 2022 (Algorithm 1 & Table 2).
//
// Pipeline (Algorithm 1):
//   1. Feature set F = { D (Overview), K (Keywords), G (Genres), DT (Director), C (Top-3 Cast) }
//   2. Text preprocessing on D: clean -> lowercase -> remove English stop words -> stem -> TF-IDF
//   3. Binary one-hot encoding on K, G, DT, C
//   4. Per-feature cosine similarity vector:
//        s_ij = [sim_D, sim_K, sim_G, sim_DT, sim_C]
//   5. Multi-dimensional KNN distance to self-vector (1, 1, 1, 1, 1):
//        dist_ij = sqrt(sum_k (1 - s_{k,ij})^2)  in [0, sqrt(5) ≈ 2.236]
//      Lower distance = higher similarity (matches Tables 8-10 in the paper).
//   6. Popularity Class Prediction (Table 2) from Top-N similar movies' ratings:
//        SDH (9-10), SH (8-8.9), H (7-7.9), AA (6-6.9), A (5-5.9), F (0-4.9).

import { prisma } from "../config/prisma";
import { notFound } from "../utils/httpError";
import { getPresetSources, mapMovie, type MovieDTO } from "./MovieService";

export interface FeatureSimilarityBreakdown {
  description: number;
  keywords: number;
  genres: number;
  director: number;
  cast: number;
}

export interface SimilarMovieResult {
  movie: MovieDTO;
  similarityScore: number; // 0..100 (%)
  distance: number; // 0..2.236 (lower = more similar, as in Tables 8-10)
  breakdown: FeatureSimilarityBreakdown;
  matchedReasons: string[];
}

export interface PersonalizedRecommendationResult {
  movie: MovieDTO;
  matchScore: number; // 0..100 (%)
  reason: string;
  basedOnTitle?: string | undefined;
}

export type PopularityClassCode = "SDH" | "SH" | "H" | "AA" | "A" | "F";

export interface PopularityPredictionResult {
  predictedRating: number;
  popularityClass: PopularityClassCode;
  popularityLabel: string;
  similarMovies: SimilarMovieResult[];
}

interface FeatureMovieInput {
  id: string;
  title: string;
  overview: string;
  genres: string[];
  director: string;
  castNames: string[];
  keywords?: string[] | undefined;
}

interface EncodedMovie {
  id: string;
  tfidf: Map<string, number>;
  keywordsBin: Set<string>;
  genresBin: Set<string>;
  directorBin: Set<string>;
  castBin: Set<string>;
}

const STOP_WORDS = new Set([
  "a", "about", "above", "after", "again", "against", "all", "am", "an", "and",
  "any", "are", "as", "at", "be", "because", "been", "before", "being", "below",
  "between", "both", "but", "by", "can", "could", "did", "do", "does", "doing",
  "down", "during", "each", "few", "for", "from", "further", "had", "has", "have",
  "having", "he", "her", "here", "hers", "herself", "him", "himself", "his", "how",
  "i", "if", "in", "into", "is", "it", "its", "itself", "just", "me", "more",
  "most", "my", "myself", "no", "nor", "not", "now", "of", "off", "on", "once",
  "only", "or", "other", "our", "ours", "ourselves", "out", "over", "own", "same",
  "she", "should", "so", "some", "such", "than", "that", "the", "their", "theirs",
  "them", "themselves", "then", "there", "these", "they", "this", "those", "through",
  "to", "too", "under", "until", "up", "very", "was", "we", "were", "what", "when",
  "where", "which", "while", "who", "whom", "why", "will", "with", "would", "you",
  "your", "yours", "yourself", "yourselves", "one", "two", "also", "must", "film",
  "movie", "story", "life", "world", "new", "man", "woman", "young", "find", "finds",
]);

/** Lightweight English suffix stemmer (Step 2 of Section III-B) */
function stemWord(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("ing") && word.length > 5) return word.slice(0, -3);
  if (word.endsWith("ed") && word.length > 4) return word.slice(0, -2);
  if (word.endsWith("es") && word.length > 4) return word.slice(0, -2);
  if (word.endsWith("ly") && word.length > 4) return word.slice(0, -2);
  if (word.endsWith("ment") && word.length > 6) return word.slice(0, -4);
  if (word.endsWith("ness") && word.length > 6) return word.slice(0, -4);
  if (word.endsWith("tion") && word.length > 6) return word.slice(0, -4);
  if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) {
    return word.slice(0, -1);
  }
  return word;
}

/** Step 1–3: Clean, tokenize, remove stop words, and stem */
function preprocessText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
    .map(stemWord)
    .filter((w) => w.length > 2);
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Cosine similarity for sparse TF-IDF maps */
function cosineSimMap(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const val of a.values()) normA += val * val;
  for (const val of b.values()) normB += val * val;
  if (normA === 0 || normB === 0) return 0;

  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const [term, val] of smaller.entries()) {
    const other = larger.get(term);
    if (other !== undefined) dot += val * other;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** Cosine similarity for binary one-hot encoded sets: |A ∩ B| / sqrt(|A| * |B|) */
function cosineSimSet(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of smaller) {
    if (larger.has(item)) intersection++;
  }
  return intersection / Math.sqrt(a.size * b.size);
}

/** Build TF-IDF vectors (Step 4–6) and binary one-hot encodings (Algorithm 1 lines 1–5) */
function encodeCorpus(items: FeatureMovieInput[]): Map<string, EncodedMovie> {
  const N = Math.max(1, items.length);
  const tokenizedDocs = new Map<string, string[]>();
  const df = new Map<string, number>();

  for (const item of items) {
    const tokens = preprocessText(`${item.title} ${item.overview}`);
    tokenizedDocs.set(item.id, tokens);
    const uniqueTerms = new Set(tokens);
    for (const term of uniqueTerms) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const encoded = new Map<string, EncodedMovie>();

  for (const item of items) {
    const tokens = tokenizedDocs.get(item.id) ?? [];
    const totalWords = Math.max(1, tokens.length);
    const counts = new Map<string, number>();
    for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1);

    const tfidf = new Map<string, number>();
    for (const [term, count] of counts.entries()) {
      const tf = count / totalWords;
      const idf = Math.log((N + 1) / ((df.get(term) ?? 0) + 1)) + 1;
      tfidf.set(term, tf * idf);
    }

    // Keywords: use explicit keywords if supplied, otherwise top-8 highest TF-IDF terms
    const keywordList =
      item.keywords && item.keywords.length > 0
        ? item.keywords.flatMap((k) => preprocessText(k))
        : Array.from(tfidf.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([term]) => term);

    const isPlaceholderDirector =
      /^unknown(\s+director)?$/i.test(item.director.trim());
    const directorTokens = isPlaceholderDirector
      ? []
      : item.director
          .split(/[,/&]/)
          .map(normalizeToken)
          .filter(Boolean);

    // Paper Section III-A: extract first 3 primary cast members
    const castTokens = item.castNames
      .slice(0, 3)
      .map(normalizeToken)
      .filter(Boolean);

    encoded.set(item.id, {
      id: item.id,
      tfidf,
      keywordsBin: new Set(keywordList),
      genresBin: new Set(item.genres.map(normalizeToken).filter(Boolean)),
      directorBin: new Set(directorTokens),
      castBin: new Set(castTokens),
    });
  }

  return encoded;
}

/** Compute 5D feature similarity vector and KNN distance between two encoded movies */
function compareMovies(
  target: EncodedMovie,
  candidate: EncodedMovie,
): {
  distance: number;
  similarityScore: number;
  breakdown: FeatureSimilarityBreakdown;
  matchedReasons: string[];
} {
  const description = cosineSimMap(target.tfidf, candidate.tfidf);
  const keywords = cosineSimSet(target.keywordsBin, candidate.keywordsBin);
  const genres = cosineSimSet(target.genresBin, candidate.genresBin);
  const director = cosineSimSet(target.directorBin, candidate.directorBin);
  const cast = cosineSimSet(target.castBin, candidate.castBin);

  // Multi-dimensional distance from ideal self-vector (1, 1, 1, 1, 1)
  const diffs = [
    1 - description,
    1 - keywords,
    1 - genres,
    1 - director,
    1 - cast,
  ];
  const distance = Math.sqrt(diffs.reduce((sum, d) => sum + d * d, 0));

  // Weighted content similarity percentage (0..100%)
  const weightedSim =
    genres * 0.35 +
    description * 0.25 +
    keywords * 0.15 +
    director * 0.15 +
    cast * 0.1;
  const similarityScore = Math.min(99, Math.round(weightedSim * 100));

  const matchedReasons: string[] = [];
  if (director > 0) matchedReasons.push("Same Director");
  if (cast > 0) matchedReasons.push("Shared Cast");
  if (genres >= 0.5) matchedReasons.push("Matching Genres");
  else if (genres > 0) matchedReasons.push("Related Genre");
  if (description >= 0.12 || keywords >= 0.15) {
    matchedReasons.push("Similar Storyline");
  }

  return {
    distance: Number(distance.toFixed(4)),
    similarityScore,
    breakdown: {
      description: Number(description.toFixed(3)),
      keywords: Number(keywords.toFixed(3)),
      genres: Number(genres.toFixed(3)),
      director: Number(director.toFixed(3)),
      cast: Number(cast.toFixed(3)),
    },
    matchedReasons,
  };
}

/** Table 2 in paper: classify predicted IMDb/voteAverage rating into 6 classes */
export function classifyPopularity(rating: number): {
  code: PopularityClassCode;
  label: string;
} {
  if (rating >= 9.0) return { code: "SDH", label: "Super-Duper Hit" };
  if (rating >= 8.0) return { code: "SH", label: "Super Hit" };
  if (rating >= 7.0) return { code: "H", label: "Hit" };
  if (rating >= 6.0) return { code: "AA", label: "Above Average" };
  if (rating >= 5.0) return { code: "A", label: "Average" };
  return { code: "F", label: "Flop" };
}

function toFeatureInput(movie: MovieDTO): FeatureMovieInput {
  return {
    id: movie.id,
    title: movie.title,
    overview: movie.overview,
    genres: movie.genres,
    director: movie.director,
    castNames: movie.cast.map((c) => c.name),
  };
}

const CORPUS_CACHE_TTL_MS = 15 * 60 * 1000;
const SIMILAR_CACHE_TTL_MS = 15 * 60 * 1000;
const SIMILAR_CACHE_MAX_ENTRIES = 500;
const PERSONALIZED_CACHE_TTL_MS = 3 * 60 * 1000;
const PERSONALIZED_CACHE_MAX_ENTRIES = 2000;

interface CachedCorpus {
  movies: MovieDTO[];
  movieById: Map<string, MovieDTO>;
  encoded: Map<string, EncodedMovie>;
  cachedAt: number;
}

let cachedCorpus: CachedCorpus | null = null;
let inflightCorpusBuild: Promise<CachedCorpus> | null = null;

const similarMoviesCache = new Map<
  string,
  { results: SimilarMovieResult[]; cachedAt: number }
>();
const personalizedCache = new Map<
  string,
  { results: PersonalizedRecommendationResult[]; cachedAt: number }
>();

function setBoundedCache<T>(
  cache: Map<string, T>,
  key: string,
  value: T,
  maxEntries: number,
) {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** Call whenever Admin creates/updates catalog movies or pricing so TF-IDF vectors rebuild cleanly. */
export function invalidateRecommendationCache() {
  cachedCorpus = null;
  similarMoviesCache.clear();
  personalizedCache.clear();
}

/** Call when a specific user's Favorites or Watch History changes. */
export function invalidateUserRecommendationCache(userId: string) {
  for (const key of personalizedCache.keys()) {
    if (key.startsWith(`${userId}:`)) {
      personalizedCache.delete(key);
    }
  }
}

async function getEncodedPublishedCorpus(): Promise<CachedCorpus> {
  if (cachedCorpus && Date.now() - cachedCorpus.cachedAt < CORPUS_CACHE_TTL_MS) {
    return cachedCorpus;
  }
  if (inflightCorpusBuild) {
    return inflightCorpusBuild;
  }

  // Coalesce concurrent cold builds so 10,000 simultaneous requests run TF-IDF exactly ONCE
  inflightCorpusBuild = (async () => {
    const [rows, presetSources] = await Promise.all([
      prisma.movie.findMany({
        where: { publicationStatus: "PUBLISHED" },
        include: { pricePreset: true },
        orderBy: { popularity: "desc" },
      }),
      getPresetSources(),
    ]);
    const movies = rows.map((row) => mapMovie(row, presetSources));
    const movieById = new Map(movies.map((m) => [m.id, m]));
    const encoded = encodeCorpus(movies.map(toFeatureInput));
    const built: CachedCorpus = {
      movies,
      movieById,
      encoded,
      cachedAt: Date.now(),
    };
    cachedCorpus = built;
    return built;
  })();

  try {
    return await inflightCorpusBuild;
  } finally {
    inflightCorpusBuild = null;
  }
}

export const RecommendationService = {
  /** Algorithm 1: Top-N most similar movies for a given movieId (cached for 15 min) */
  async getSimilarMovies(
    movieId: string,
    limit = 8,
  ): Promise<SimilarMovieResult[]> {
    const safeLimit = Math.min(20, Math.max(1, limit));
    const cacheKey = `${movieId}:${safeLimit}`;
    const cached = similarMoviesCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < SIMILAR_CACHE_TTL_MS) {
      return cached.results;
    }

    const { movies, movieById, encoded } = await getEncodedPublishedCorpus();
    const targetMovie = movieById.get(movieId);
    if (!targetMovie) throw notFound("Movie not found");

    const targetEncoded = encoded.get(movieId)!;

    const results = movies
      .filter((candidate) => candidate.id !== movieId)
      .map((candidate) => {
        const candidateEncoded = encoded.get(candidate.id)!;
        const comparison = compareMovies(targetEncoded, candidateEncoded);
        return {
          movie: candidate,
          ...comparison,
        };
      })
      .sort(
        (a, b) =>
          a.distance - b.distance ||
          b.similarityScore - a.similarityScore ||
          b.movie.voteAverage - a.movie.voteAverage,
      )
      .slice(0, safeLimit);

    setBoundedCache(
      similarMoviesCache,
      cacheKey,
      { results, cachedAt: Date.now() },
      SIMILAR_CACHE_MAX_ENTRIES,
    );
    return results;
  },

  /** Personalized Top-N recommendations for a user using cached TF-IDF corpus + per-user TTL cache */
  async getPersonalizedForUser(
    userId: string,
    limit = 10,
  ): Promise<PersonalizedRecommendationResult[]> {
    const safeLimit = Math.min(30, Math.max(1, limit));
    const cacheKey = `${userId}:${safeLimit}`;
    const cached = personalizedCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < PERSONALIZED_CACHE_TTL_MS) {
      return cached.results;
    }

    const [{ movies, movieById, encoded }, favorites, history] =
      await Promise.all([
        getEncodedPublishedCorpus(),
        prisma.favorite.findMany({
          where: { userId, movieId: { not: null } },
          select: { movieId: true },
        }),
        prisma.watchHistory.findMany({
          where: { userId, movieId: { not: null } },
          orderBy: { lastWatchedAt: "desc" },
          select: { movieId: true, progressSeconds: true, totalSeconds: true },
        }),
      ]);

    if (movies.length === 0) return [];

    // Seed movies with interaction weights (favorites = 1.5, watch history = 1.0),
    // keeping only seeds that are currently PUBLISHED so hidden movies don't poison scoring.
    const seedWeights = new Map<string, number>();
    const completedIds = new Set<string>();

    for (const fav of favorites) {
      if (fav.movieId && movieById.has(fav.movieId)) {
        seedWeights.set(fav.movieId, (seedWeights.get(fav.movieId) ?? 0) + 1.5);
      }
    }
    for (const h of history) {
      if (!h.movieId || !movieById.has(h.movieId)) continue;
      seedWeights.set(h.movieId, (seedWeights.get(h.movieId) ?? 0) + 1.0);
      if (h.totalSeconds > 0 && h.progressSeconds / h.totalSeconds >= 0.9) {
        completedIds.add(h.movieId);
      }
    }

    // Cold-start fallback: new users (or users whose prior seeds are hidden) get top-rated popular titles
    if (seedWeights.size === 0) {
      const coldResults = movies.slice(0, safeLimit).map((movie) => ({
        movie,
        matchScore: Math.min(98, Math.round(movie.voteAverage * 10)),
        reason: "Popular on CineVault",
      }));
      setBoundedCache(
        personalizedCache,
        cacheKey,
        { results: coldResults, cachedAt: Date.now() },
        PERSONALIZED_CACHE_MAX_ENTRIES,
      );
      return coldResults;
    }

    const results: PersonalizedRecommendationResult[] = [];

    for (const candidate of movies) {
      if (completedIds.has(candidate.id) || seedWeights.has(candidate.id)) {
        continue;
      }
      const candidateEncoded = encoded.get(candidate.id)!;

      let totalWeight = 0;
      let weightedSimSum = 0;
      let bestSeedTitle: string | undefined;
      let bestSeedSim = -1;
      let bestReasons: string[] = [];

      for (const [seedId, weight] of seedWeights.entries()) {
        const seedEncoded = encoded.get(seedId);
        const seedMovie = movieById.get(seedId);
        if (!seedEncoded || !seedMovie) continue;

        const cmp = compareMovies(seedEncoded, candidateEncoded);
        weightedSimSum += cmp.similarityScore * weight;
        totalWeight += weight;

        if (cmp.similarityScore > bestSeedSim) {
          bestSeedSim = cmp.similarityScore;
          bestSeedTitle = seedMovie.title;
          bestReasons = cmp.matchedReasons;
        }
      }

      const avgSim = totalWeight > 0 ? weightedSimSum / totalWeight : 0;
      const blendedScore = Math.min(
        99,
        Math.round(avgSim * 0.75 + bestSeedSim * 0.25),
      );

      const reasonTag =
        bestReasons.length > 0 ? ` (${bestReasons.slice(0, 2).join(", ")})` : "";
      const reason = bestSeedTitle
        ? `Similar to ${bestSeedTitle}${reasonTag}`
        : "Recommended for you";

      results.push({
        movie: candidate,
        matchScore: Math.max(blendedScore, 35),
        reason,
        basedOnTitle: bestSeedTitle,
      });
    }

    const finalResults = results
      .sort(
        (a, b) =>
          b.matchScore - a.matchScore ||
          b.movie.voteAverage - a.movie.voteAverage,
      )
      .slice(0, safeLimit);

    setBoundedCache(
      personalizedCache,
      cacheKey,
      { results: finalResults, cachedAt: Date.now() },
      PERSONALIZED_CACHE_MAX_ENTRIES,
    );
    return finalResults;
  },

  /** Module 1 + Module 2 (Table 2): Predict popularity class for an upcoming/draft movie */
  async predictUpcomingMovie(input: {
    title: string;
    overview: string;
    genres: string[];
    director?: string | undefined;
    cast?: string | undefined;
    keywords?: string[] | undefined;
  }): Promise<PopularityPredictionResult> {
    const { movies } = await getEncodedPublishedCorpus();

    const draftId = "__upcoming_draft__";
    const castNames = input.cast
      ? input.cast
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const corpusInputs: FeatureMovieInput[] = [
      ...movies.map(toFeatureInput),
      {
        id: draftId,
        title: input.title,
        overview: input.overview,
        genres: input.genres,
        director: input.director ?? "",
        castNames,
        keywords: input.keywords,
      },
    ];

    const corpus = encodeCorpus(corpusInputs);
    const draftEncoded = corpus.get(draftId)!;

    const topSimilar = movies
      .map((candidate) => {
        const candidateEncoded = corpus.get(candidate.id)!;
        const comparison = compareMovies(draftEncoded, candidateEncoded);
        return {
          movie: candidate,
          ...comparison,
        };
      })
      .sort(
        (a, b) =>
          a.distance - b.distance ||
          b.similarityScore - a.similarityScore ||
          b.movie.voteAverage - a.movie.voteAverage,
      )
      .slice(0, 10);

    // Distance-weighted average of Top-N similar movies' ratings
    let weightSum = 0;
    let ratingSum = 0;
    for (const item of topSimilar) {
      const weight = 1 / (item.distance + 0.25);
      ratingSum += item.movie.voteAverage * weight;
      weightSum += weight;
    }

    const predictedRating =
      weightSum > 0 ? Number((ratingSum / weightSum).toFixed(1)) : 7.0;
    const { code, label } = classifyPopularity(predictedRating);

    return {
      predictedRating,
      popularityClass: code,
      popularityLabel: label,
      similarMovies: topSimilar.slice(0, 5),
    };
  },
};
