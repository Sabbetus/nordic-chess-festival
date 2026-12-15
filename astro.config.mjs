import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';

/** Links in written content (news, FAQ, privacy ...) that leave the site open in a new tab. Our own links, including nordicchess.fi ones, stay in the tab. */
const externalLinksInNewTab = {
  name: 'external-links-in-new-tab',
  element: {
    filter: ['a'],
    visit(node, ctx) {
      const href = node.properties?.href;
      if (typeof href !== 'string' || !/^https?:\/\//i.test(href) || /^https?:\/\/(www\.)?nordicchess\.fi(\/|$)/i.test(href)) return;
      ctx.setProperty(node, 'target', '_blank');
      ctx.setProperty(node, 'rel', 'noopener noreferrer');
    },
  },
};

export default defineConfig({
  markdown: { processor: satteri({ hastPlugins: [externalLinksInNewTab] }) },
  site: 'https://nordicchess.fi',
  trailingSlash: 'always',
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'fi'],
    routing: { prefixDefaultLocale: false },
  },
  integrations: [
    sitemap({
      i18n: { defaultLocale: 'en', locales: { en: 'en', fi: 'fi' } },
      // Placeholder content is marked noindex, so keep it out of the sitemap too.
      filter: (page) => !page.includes('placeholder-') && !page.includes('/admin/') && !page.includes('/register/thanks/'),
    }),
  ],
});
