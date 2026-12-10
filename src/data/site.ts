export const site = {
  url: 'https://nordicchess.fi',
  email: 'info@nordicchess.fi',
  organiser: 'Nordic Chess Festival ry',
  businessId: '3610201-7',
  // Interim newsletter signup. Replace when a proper mailing list provider is chosen.
  newsletterUrl:
    'https://docs.google.com/forms/d/e/1FAIpQLSc2lMLuaor4bIIDlV-7nadU3bqa1wGkDUoC3rNvhu9o2xZ1Gg/viewform',
  // The Main Event on chess-results.com.
  chessResultsUrl: 'https://s3.chess-results.com/tnr1555161.aspx' as string | null,
  // Social media profiles: shown in the footer, the newsletter band, the contact page and the registration confirmation,
  // and given to search engines as the organisation's profiles (sameAs). Icons: src/components/SocialLinks.astro.
  social: [
    { key: 'facebook', name: 'Facebook', handle: 'Nordic Chess Festival', url: 'https://www.facebook.com/profile.php?id=61597144293722' },
    { key: 'instagram', name: 'Instagram', handle: '@nordicchess', url: 'https://www.instagram.com/nordicchess/' },
    { key: 'x', name: 'X', handle: '@nordicchessfest', url: 'https://x.com/nordicchessfest' },
    { key: 'threads', name: 'Threads', handle: '@nordicchess', url: 'https://www.threads.com/@nordicchess' },
    { key: 'linkedin', name: 'LinkedIn', handle: 'Nordic Chess Festival', url: 'https://www.linkedin.com/company/nordic-chess-festival' },
  ],
  partners: [
    { name: 'Chess Tournament Calendar', url: 'https://chesstournamentcalendar.com' },
    { name: 'The Chess Herald', url: 'https://chessherald.com' },
  ],
} as const;
