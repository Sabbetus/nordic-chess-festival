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
  partners: [
    { name: 'Chess Tournament Calendar', url: 'https://chesstournamentcalendar.com' },
    { name: 'The Chess Herald', url: 'https://chessherald.com' },
  ],
} as const;
