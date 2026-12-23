// Seed motions: real ballot items from SEC EDGAR filings of companies whose shares have a stock token on Robinhood Chain.
// Wording is neutral and follows the filing. Every link here was opened while writing this file (see LARP-AUDIT.md).
// "realVote" is the company's own result; the floor vote here is a separate, non-binding count among token holders.
const edgar = (cik, acc, doc) => `https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replaceAll("-", "")}/${doc}`;

export const SEED_MOTIONS = Object.freeze([
  {
    id: "cost-2027-say-on-pay",
    token: "COST",
    company: "Costco Wholesale",
    kind: "Company ballot item",
    title: "Approve, on an advisory basis, the pay of Costco's named executive officers",
    text: "Proposal 3 on Costco's ballot for its annual meeting on 21 January 2027. A yes vote approves the executive pay described in the proxy statement; the vote is advisory. Costco's board recommends a vote for it. Holders of the COST stock token cannot vote at that meeting.",
    meeting: "2027-01-21",
    realVote: { status: "pending", summary: "Vote not held yet. Meeting on 21 Jan 2027, record date 13 Nov 2026." },
    sources: [{ label: "Costco proxy statement (DEF 14A), filed 9 Dec 2026", url: edgar(909832, "0000909832-26-000176", "cost-20261209.htm") }],
    closeAt: "2027-01-20T00:00:00Z",
  },
  {
    id: "msft-2026-chair-ceo",
    token: "MSFT",
    company: "Microsoft",
    kind: "Shareholder proposal",
    title: "Separate the roles of Board Chair and CEO at Microsoft",
    text: "Shareholder proposal 7 at Microsoft's annual meeting on 8 December 2026: asks that the Board Chair be a different person from the CEO. Microsoft's board recommended a vote against it.",
    meeting: "2026-12-08",
    realVote: { status: "not approved", for: "1164849622", against: "3970358823", abstain: "26911691", pctFor: "22.68", summary: "Not approved: 22.68% of votes cast were for." },
    sources: [
      { label: "Microsoft 8-K with certified results, filed 9 Dec 2026", url: edgar(789019, "0001193125-26-492053", "d189247d8k.htm") },
      { label: "Microsoft proxy statement (DEF 14A), filed 21 Oct 2026", url: edgar(789019, "0001193125-26-427849", "d61756ddef14a.htm") },
    ],
    closeAt: "2027-01-15T00:00:00Z",
  },
  {
    id: "tsla-2026-say-on-pay",
    token: "TSLA",
    company: "Tesla",
    kind: "Company ballot item",
    title: "Approve, on an advisory basis, the pay of Tesla's named executive officers",
    text: "Proposal 2 at Tesla's annual meeting on 3 December 2026, a management proposal on executive pay. The vote is advisory.",
    meeting: "2026-12-03",
    realVote: { status: "approved", for: "2514222593", against: "388109667", abstain: "6503148", summary: "Approved: 2,514,222,593 for, 388,109,667 against." },
    sources: [
      { label: "Tesla 8-K with certified results, filed 3 Dec 2026", url: edgar(1318605, "0001628280-26-077324", "tsla-20261203.htm") },
      { label: "Tesla proxy statement (DEF 14A), filed 19 Oct 2026", url: edgar(1318605, "0001104659-26-116700", "tm267596-1_def14a.htm") },
    ],
    closeAt: "2027-01-15T00:00:00Z",
  },
  {
    id: "googl-2026-equal-voting",
    token: "GOOGL",
    company: "Alphabet",
    kind: "Shareholder proposal",
    title: "Give every Alphabet share an equal vote",
    text: "Shareholder proposal 7 at Alphabet's 2026 annual meeting, on equal shareholder voting. Class B shares carry ten votes each and Class A one, and both classes voted together. The GOOGL stock token tracks Class A.",
    meeting: "2026-06",
    realVote: { status: "not approved", for: "3847324128", against: "8502953219", abstain: "20150717", summary: "Not approved: 3,847,324,128 votes for, 8,502,953,219 against." },
    sources: [
      { label: "Alphabet 8-K with results, filed 11 Jun 2026", url: edgar(1652044, "0001193125-26-267578", "d57679d8k.htm") },
      { label: "Alphabet proxy statement (DEF 14A), filed 24 Apr 2026", url: edgar(1652044, "0001308179-26-000342", "goog-20260424.htm") },
    ],
    closeAt: "2027-01-15T00:00:00Z",
  },
  {
    id: "nvda-2026-simple-majority",
    token: "NVDA",
    company: "NVIDIA",
    kind: "Shareholder proposal",
    title: "Replace NVIDIA's supermajority voting rules with a simple majority",
    text: "Non-binding stockholder proposal 4 at NVIDIA's annual meeting on 24 June 2026: replace the supermajority voting provisions in the charter and bylaws with a simple majority standard.",
    meeting: "2026-06-24",
    realVote: { status: "approved (non-binding)", for: "14589671908", against: "2210282205", abstain: "56735273", summary: "Approved, non-binding: 14,589,671,908 for, 2,210,282,205 against." },
    sources: [
      { label: "NVIDIA 8-K with results, filed 30 Jun 2026", url: edgar(1045810, "0001045810-26-000056", "nvda-20260624.htm") },
      { label: "NVIDIA proxy statement (DEF 14A), filed 12 May 2026", url: edgar(1045810, "0001045810-26-000036", "nvda-20260512.htm") },
    ],
    closeAt: "2027-01-15T00:00:00Z",
  },
]);

export const SOURCES = Object.freeze({
  rhjPage: { label: "Robinhood, Invest with Stock Tokens (robinhood.com/rhj/stocktokens)", url: "https://robinhood.com/rhj/stocktokens/" },
  rhDocs: { label: "Robinhood Chain docs, Stock Tokens", url: "https://docs.robinhood.com/chain/stock-tokens/" },
  rhjDocs: { label: "Robinhood Assets (Jersey) Limited docs", url: "https://docs.robinhood.com/rhj/" },
  quote: "Stock Tokens are tokenized debt securities issued by Robinhood Assets (Jersey) Limited. They provide economic exposure to underlying securities but do not grant investors any legal or beneficial rights in, or against the issuer of, those underlying securities.",
  multiplierQuote: "The platform manages dividends and stock splits through an onchain multiplier, which adjusts the shares-per-token ratio while keeping your raw balance static until redemption.",
});
