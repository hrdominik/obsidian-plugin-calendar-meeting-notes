/**
 * Bereinigt Einladungstexte deterministisch auf das Wesentliche (Agenda/Kontext):
 * - Entfernt Standard-Konferenz-Footer (Teams, Zoom, Webex, Google Meet)
 * - Schneidet Grußformeln, E-Mail-Signaturen, Weiterleitungs-Header & Disclaimer ab
 * - Begrenzt überlange Mail-Ketten sauber
 */

const CUT_PATTERNS: RegExp[] = [
  // MS Teams Trennlinie (10+ Unterstriche oder Bindestriche)
  /^[ \t]*_{10,}[ \t]*$/m,
  // MS Teams Deutsch / Englisch
  /^[ \t]*(Microsoft Teams[- ]?(Besprechung|meeting|Need help\?|Benötigen Sie Hilfe\?))/im,
  /^[ \t]*(Jetzt an der Besprechung teilnehmen|Join the meeting now|Click here to join the meeting)/im,
  // Zoom / Webex / Google Meet
  /^[ \t]*(Join Zoom Meeting|Zoom-Meeting beitreten|Hier klicken,? um dem Zoom-Meeting beizutreten)/im,
  /^[ \t]*(Join Webex meeting|Webex-Meeting beitreten|When it's time, join your Webex meeting)/im,
  /^[ \t]*(Join with Google Meet|Mit Google Meet teilnehmen|Per Google Meet teilnehmen)/im,
  // Weiterleitungs- / Antwort-Blöcke
  /^[ \t]*-{3,}\s*(Original Message|Ursprüngliche Nachricht|Forwarded message|Weitergeleitete Nachricht)\s*-{3,}/im,
  /^[ \t]*(Begin forwarded message|Anfang der weitergeleiteten Nachricht)\s*:/im,
  /^[ \t]*(Von|From)\s*:\s*.+\n[ \t]*(Gesendet|Sent|Datum|Date)\s*:/im,
  // Standard-Signaturtrenner
  /^[ \t]*--[ \t]*$/m,
  // Deutsche & englische Grußformeln am Zeilenanfang
  /^[ \t]*(Mit freundlichen Gr[üu]ßen|Freundliche Gr[üu]ße|Viele Gr[üu]ße|Beste Gr[üu]ße|Sch[öo]ne Gr[üu]ße|Liebe Gr[üu]ße|Herzliche Gr[üu]ße|MfG|VG|LG)\b[,!]?[ \t]*$/im,
  /^[ \t]*(Best regards|Kind regards|Warm regards|Regards|Sincerely|Cheers|Thanks|Thank you|Many thanks)\b[,!]?[ \t]*$/im,
  // Rechtliche Footer / Disclaimer
  /^[ \t]*(Confidentiality Notice|Vertraulichkeitshinweis|Diese E-Mail enth[äa]lt vertrauliche|Sitz der Gesellschaft|Amtsgericht\s)/im,
];

const MAX_AGENDA_LINES = 15;
const MAX_AGENDA_CHARS = 1000;

function stripBasicHtml(input: string): string {
  if (!/<[a-z][\s\S]*>/i.test(input)) return input;
  return input
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi, "[$2]($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"');
}

export function cleanInviteBody(rawNotes: string | null | undefined, stripFooters = true): string {
  if (!rawNotes) return "";
  let text = stripBasicHtml(rawNotes).replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  if (stripFooters) {
    let cutIndex = text.length;
    for (const pattern of CUT_PATTERNS) {
      const match = pattern.exec(text);
      if (match && match.index < cutIndex) {
        cutIndex = match.index;
      }
    }
    text = text.slice(0, cutIndex);
  }

  let lines = text
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .split("\n")
    .filter((line, idx, arr) => !(line === "" && (idx === 0 || idx === arr.length - 1)));

  if (lines.length === 1 && lines[0] === "") return "";

  let truncated = false;
  if (lines.length > MAX_AGENDA_LINES) {
    lines = lines.slice(0, MAX_AGENDA_LINES);
    truncated = true;
  }

  let result = lines.join("\n").trim();
  if (result.length > MAX_AGENDA_CHARS) {
    result = result.slice(0, MAX_AGENDA_CHARS).trimEnd();
    truncated = true;
  }

  return truncated ? `${result}\n…` : result;
}
