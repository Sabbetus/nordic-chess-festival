import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

/** A string per site language. Add a key here when a language is added. */
const localized = z.object({ en: z.string(), fi: z.string() });

// Invited key players and content creators. One YAML file per person in src/content/guests/.
const guests = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/guests' }),
  schema: ({ image }) =>
    z.object({
      name: z.string(),
      /** Only changes the label on the profile page; the guests are listed in one row-by-row grid sorted by `order`. */
      kind: z.enum(['gm', 'creator', 'player']),
      /** FIDE title, shown before the name, e.g. "GM". */
      title: z.string().optional(),
      federation: z.string().length(3).optional(),
      fideId: z.number().int().optional(),
      /** Current FIDE standard rating and the rating list month it comes from, e.g. { value: 2594, month: '2026-10' }. */
      rating: z.object({ value: z.number().int(), month: z.string().regex(/^\d{4}-\d{2}$/) }).optional(),
      /** Highest FIDE rating ever reached (does not go stale, unlike the current rating). */
      peakRating: z.number().int().optional(),
      photo: image().optional(),
      photoAlt: localized.optional(),
      /** Author and licence, e.g. "Jane Doe, CC BY-SA 4.0". Required by most Commons licences. */
      photoCredit: z.string().optional(),
      /** Page the photo came from (Wikimedia Commons file page). */
      photoSourceUrl: z.url().optional(),
      /** CSS object-position for cropping portraits, e.g. "50% 20%". */
      photoPosition: z.string().optional(),
      /** Where the wide social-sharing crop (1.91:1) of the portrait starts, from the top (0) to the bottom (1) of the photo. */
      socialCropY: z.number().min(0).max(1).default(0.15),
      tagline: localized.optional(),
      bio: localized,
      links: z.array(z.object({ label: z.string(), url: z.url() })).default([]),
      /** Lower numbers are shown first. */
      order: z.number().default(100),
      /** True to leave the guest out of the daily social media introductions (the guest stays everywhere else). Remove it to include the guest in the next round. */
      socialSkip: z.boolean().default(false),
      /** True for dummy entries that must be replaced before launch. */
      placeholder: z.boolean().default(false),
    }),
});

// News articles: src/content/news/<lang>/<slug>.md. The same slug in each language links them.
const news = defineCollection({
  loader: glob({ pattern: '*/*.md', base: './src/content/news' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    summary: z.string(),
    /** Id of a guest whose picture is shown when the article is shared (/og/guests/<id>.jpg); without it the festival banner is used. */
    shareGuest: z.string().optional(),
    placeholder: z.boolean().default(false),
  }),
});

const faq = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/faq' }),
  schema: z.object({
    question: localized,
    answer: localized,
    /** The sub-header the question is listed under; the headings are in the translations (faq.categories). */
    category: z.enum(['general', 'registration', 'tournament', 'travel']).default('general'),
    order: z.number().default(100),
  }),
});

const sideEvents = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/side-events' }),
  schema: z.object({
    title: localized,
    description: localized,
    when: localized.optional(),
    entryFee: localized.optional(),
    order: z.number().default(100),
    placeholder: z.boolean().default(false),
  }),
});

// Competition regulations: one Markdown file per language (en.md, fi.md).
const regulations = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/regulations' }),
  schema: z.object({ title: z.string() }),
});

// Privacy policy: one Markdown file per language (en.md, fi.md).
const privacy = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/privacy' }),
  schema: z.object({ title: z.string(), updated: z.string(), draft: z.boolean().default(true) }),
});

export const collections = { guests, news, faq, sideEvents, regulations, privacy };
