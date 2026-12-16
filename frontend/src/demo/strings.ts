/**
 * The demo's own texts, in Hebrew, the language the run plays in. The app's texts stay in its
 * locale files; these word only what the demo draws: the card agents' pages, the plain cards and
 * the playback bar.
 */
export const DEMO_TEXT = {
  unavailable: 'לא זמין בהדגמה.',
  failed: 'ההדגמה נעצרה: ',
  acts: {
    start: 'פותחים את הסקירה של דצמבר',
    firstStatement: (agent: string) => `דף החשבון של ${agent} מגיע`,
    working: (agent: string) => `עובדים עם החיובים של ${agent}`,
    later: (agent: string) => `שלושה ימים אחר כך: דף החשבון של ${agent}`,
  },
  bar: {
    label: 'ניגון',
    play: 'הפעלה',
    pause: 'השהיה',
    resume: 'המשך',
    pauseHint: 'אפשר גם בלחיצה על הדף, או במקש הרווח',
    replay: 'מההתחלה',
    speed: 'מהירות',
    previous: 'המערכה הקודמת',
    next: 'המערכה הבאה',
    progress: 'התקדמות ההרצה',
    act: (n: number, total: number, title: string) => `${n} מתוך ${total}: ${title}`,
  },
  agentPage: {
    title: (agent: string) => `${agent}: דפי החשבון`,
    lead: 'עמוד דפי החשבון של סוכן הכרטיס. כאן טוענים את דף החשבון החודשי שהורד מאתר הכרטיס.',
    file: 'קובץ דף החשבון (PDF)',
    upload: 'העלאה',
    reading: 'קורא את דף החשבון…',
    loaded: 'דפי חשבון שנטענו',
    none: 'עדיין לא נטען דף חשבון.',
    rows: (n: number) => `${n} חיובים`,
  },
  cards: {
    standIn: 'במקום המסך של Google',
    google: 'Google: בחירת חשבון',
    sampleAccount: 'חשבון Google לדוגמה',
    sourceTitle: (agent: string) => `כך מורידים את דף החשבון של ${agent}`,
    sourceSteps: ['באתר של חברת הכרטיס', 'דפי חשבון', 'דצמבר 2026', 'הורדת PDF'],
    sourceNote: 'את הקובץ שהורד טוענים בעמוד של סוכן הכרטיס.',
    laterTitle: 'שלושה ימים אחר כך',
    laterText: (date: string, agent: string) => `${date}: דף החשבון של ${agent} זמין.`,
  },
  statement: {
    caption: 'דף חשבון לדוגמה',
    month: 'חודש חיוב 12/2026',
    card: 'כרטיס •••• 1234',
    columns: ['תאריך', 'בית עסק', 'סכום', 'תשלום'],
    more: (n: number) => `ועוד ${n} חיובים`,
  },
} as const
