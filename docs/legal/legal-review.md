---
title: Legal review
last_reviewed: 2026-12-10
review_interval_months: 6
reviewed_by: Claude (AI draft, pending owner and legal professional review)
---

# Legal review (法務チェック)

> **This is not legal advice.** It's a structured checklist, built from primary sources (laws, official guidelines, vendor terms), of the legal obligations Hidamari is likely to have. Every item marked **Open** or **⚠** needs confirming by a qualified professional (弁護士) before launch.

## How this document is maintained

- **Review every 6 months.** CI fails once `last_reviewed` + `review_interval_months` has passed (see [`scripts/legal-review/`](../../scripts/legal-review/)). It also warns 30 days before the deadline.
- **To pass a review:** re-check every item against the current law and terms, update the items, set `last_reviewed` and `reviewed_by` in the front matter, and add a row to the [audit log](#audit-log) **with the same date**. CI checks that the date and the log row match.
- **`review_interval_months` can't be more than 6.** CI rejects a longer interval, so the deadline can't be pushed out by editing the number.
- **Laws change:** the APPI is reviewed every 3 years, and rules for children's data are under discussion now (L8). Review straight away whenever a law, a vendor's terms, or a Hidamari feature that touches data changes. Don't wait for the 6-month deadline.

## Status key

| Status | Meaning |
|---|---|
| **Designed** | The requirements cover it; it still needs implementing |
| **Open** | Not resolved; needs a decision or a professional opinion |
| **N/A** | Checked and doesn't apply, with the reason |
| ⚠ | The article number or detail needs confirming against the current official text |

---

## 1. Personal information (個人情報の保護に関する法律, APPI)

| ID | Obligation | How it applies to Hidamari | What we do | Status |
|---|---|---|---|---|
| L1 | **Consent before obtaining 要配慮個人情報 (sensitive personal data)**. Medical history and physical or mental disability are listed. (法2条3項, 20条2項 ⚠) | Signed-in adults' stored conversations (90 days) and the notes Hidamari writes from them (FR11, ADR 0009) will often contain mental-health information. | Explicit consent screen before sign-up (FR11). | Designed |
| L1a | Same as L1, for **anonymous chats** | Messages pass through our server to Anthropic but aren't stored. Is that "obtaining" (取得) personal information? Anonymous chats can still contain identifying details. | Not stored or logged (NFR-P1); notice shown before the first message (FR3). | **Open:** ask a professional. **Must be answered before the public phase 1 launch**, because phase 1 is anonymous only, teens included. |
| L2 | **State and publish the purpose of use** (法17条, 21条 ⚠) | All personal data. Purposes now include using stored conversations as context and writing notes from them automatically. | Privacy policy, plus a plain-language summary on the consent screen. | Designed |
| L3 | **Security measures** (安全管理措置, 法23条 ⚠) | Account DB, stored conversations and notes. | Encryption at rest, access control, minimal data (NFR-SEC3). | Designed |
| L4 | **Report leaks to the PPC and notify the people affected.** Leaks involving 要配慮個人情報 must be reported **regardless of how many people are affected**: a preliminary report (速報) within about 3–5 days, and a final report (確報) within 30 days (60 days if the leak was deliberate wrongdoing) (法26条; 規則7–8条 ⚠). | Any leak of memory data. | **We need an incident runbook** (who decides, how to report to the PPC, how to notify users with no email). | **Open:** runbook to write |
| L5 | **Overseas transfer** (法28条): consent from the person, given **after** telling them (a) the country, (b) information about that country's data-protection system, and (c) the protections the recipient takes (規則17条2項). | Anthropic (US). The DB and hosting may be outside Japan. | The consent screen names each country and links to the PPC's page on that country's system (e.g. [the US](https://www.ppc.go.jp/enforcement/infoprovision/laws/offshore_report_america/)). Prefer a DB in Japan (D4). **Anonymous users get no consent screen, only the notice (FR3).** Whether that's enough for their overseas transfer is part of L1a. | Designed (the text still needs drafting). **Open for anonymous users: answer before the public phase 1 launch.** |
| L6 | **Supervise service providers we pass data to** (委託先の監督, 法25条 ⚠) | Anthropic, the hosting provider (AWS in the Terraform design), sign-in providers. | Keep a list of each provider's data terms, reviewed in every audit. | Open |
| L7 | **Requests to see, correct, delete or stop using data** (開示・訂正・利用停止, 法33–35条 ⚠) | Signed-in users. There's no screen showing notes or stored conversations (ADR 0009). | Disclosure (開示) and correction (訂正) through a contact point, answered with an export of the account's notes and stored conversations; correction also by telling Hidamari in the chat. Stopping use (利用停止) and deletion: "delete everything" (FR11). | **Open:** confirm that a contact-point process satisfies 法33–35条 without a self-service screen; write the export procedure |
| L8 | **Children's consent.** The PPC is discussing rules for **children under 16**, including consent from a guardian (draft material, 25 Nov 2026). Current guidance on when a child can consent alone needs confirming. | Teens use Hidamari anonymously; accounts are 18+ only (FR11, FR13). | No accounts for under-18s (self-declared). **Track the amendment** and confirm whether anonymous use by under-16s is affected. | **Open:** track |

Sources:
- APPI, official translation — [japaneselawtranslation.go.jp](https://www.japaneselawtranslation.go.jp/ja/laws/download/5226/14/h28Zrw00030102je18.0_r6R5.pdf)
- PPC guidelines (通則編) — [ppc.go.jp](https://www.ppc.go.jp/personalinfo/legal/guidelines%5Ftsusoku/)
- PPC guidelines on transfers to third parties overseas — [ppc.go.jp](https://www.ppc.go.jp/personalinfo/legal/guidelines_offshore)
- PPC, reporting leaks — [ppc.go.jp](https://www.ppc.go.jp/personalinfo/legal/leakAction)
- PPC Q&A — [ppc.go.jp](https://www.ppc.go.jp/personalinfo/faq/APPI_QA/)
- PPC committee material on children (draft) — [ppc.go.jp](https://www.ppc.go.jp/files/pdf/261125_shiryou-1-2-2.pdf)

---

## 2. Medical practice and medical devices

| ID | Obligation | How it applies to Hidamari | What we do | Status |
|---|---|---|---|---|
| L9 | **Only doctors may practise medicine** (医師法17条). MHLW's 2018 notice says AI that supports diagnosis or treatment is only a support tool: **the doctor makes the diagnosis and is responsible for it.** | A chatbot that diagnosed or prescribed could be seen as practising medicine. | Never diagnose, label conditions, or suggest medication (P1, FR4). The system prompt makes this a hard rule (FR0). | Designed |
| L10 | **Software can be a regulated medical device** (医療機器プログラム, 薬機法). MHLW's guideline (2021, revised 2023) sets out how to judge it. **If any one function counts as a medical device, the whole program does.** | FR12's next steps resemble **behavioural activation**, an evidence-based *treatment* for depression. Framing them as treating depression could pull Hidamari towards being a medical device. | Frame Hidamari as everyday wellness and reflection, never as treating, preventing or diagnosing a disease (P1). No symptom scores or depression screening. **Get each feature checked against the guideline, especially FR12.** | **Open:** professional check |

Sources:
- MHLW, 医政医発1219第1号 (19 Dec 2018), AI programs and 医師法17条 — [mhlw.go.jp](https://www.mhlw.go.jp/content/10601000/000468141.pdf)
- MHLW, 「プログラムの医療機器該当性に関するガイドライン」 (revised Mar 2023) — [mhlw.go.jp](https://www.mhlw.go.jp/content/11120000/001082227.pdf)

---

## 3. Children

| ID | Obligation | How it applies to Hidamari | What we do | Status |
|---|---|---|---|---|
| L11 | **Duty to report suspected child abuse** (児童虐待防止法6条): *anyone* who finds a child they think has been abused must report it to a child guidance center or welfare office. Confidentiality duties don't override this (6条3項). The center must not reveal who reported (7条 ⚠). Abuse includes severe **psychological** abuse, such as witnessing domestic violence, not only physical harm (2条 ⚠). APPI allows sharing personal data without consent when especially necessary for a child's welfare and consent is hard to get (27条1項3号 ⚠). | A teen may describe abuse. Reporting without telling the child is likely allowed, **but Hidamari can't identify the child**: no name, school or address, and an IP address can't be traced without police and a legal process. Collecting identity would break the anonymous design and need a 24-hour human team. | **Help the child reach people who can act** (FR13.11): severity tiers, 110/119 for immediate danger, then 189, 親子のための相談LINE and a trusted adult, with the words to say and the option to rehearse. Hidamari never promises secrecy and is honest that it can't contact anyone. | **Open:** confirm with a professional that this is acceptable, and whether any duty falls on an operator who can't identify the child |
| L11a | **Danger to someone else.** Japan has no statutory "duty to warn" like the US Tarasoff rule ⚠. Confidentiality rules for licensed professionals (公認心理師法, 刑法134条) allow disclosure in emergencies but don't oblige it, and don't apply to Hidamari, which isn't a licensed professional ⚠. Duties on **anyone**: child abuse (L11); DV, where anyone who finds a victim should *try* to report (配偶者暴力防止法6条, an effort obligation ⚠). General negligence (民法709条) is the remaining risk. | A user may say a friend is suicidal, someone is being abused, or that they want to hurt someone. Hidamari is anonymous and can't warn or report. | Help the user act (FR5.1): gatekeeper steps, anonymous reporting numbers, de-escalation, 110 for imminent harm, never help with plans. **Decided provisionally, until this item is answered: no retention and no reporting, including threats of mass violence.** Reporting to police is *permitted* (刑事訴訟法239条; APPI 27条1項2号 ⚠) but not required of a private operator, and Hidamari can't identify anyone. The privacy policy says Hidamari can't contact anyone. | **Open:** confirm no duty to warn or report applies, and the negligence exposure |
| L12 | **Anthropic's requirements for products used by minors** (guidelines dated 16 Mar 2026; child safety guidance dated 26 Jun 2026). **Required:** (a) "Organizations **must** disclose to their users that they are interacting with an AI system rather than a human"; (b) follow the Usage Policy, which bans sexualising minors "in any context, including fiction or roleplay" and facilitating grooming or exploitation; (c) comply with local child-safety and privacy law and **state that compliance publicly** on the website. **Recommended:** extra safeguards for the use case (examples: age verification, content filtering, monitoring and reporting, guidance for minors), and Anthropic's child-safety system prompt if it provides one. Anthropic audits periodically and may suspend accounts with a high violation rate. | Teens use Hidamari anonymously, text only. | (a) AI disclosure (FR10). (b) Hard limits: no romance or sexual content, no role-play relationships (FR13.8), plus test cases (NFR-S4). (c) A child-safety and privacy statement on the site (to write). Safeguards: teen mode (FR13), server rules plus a parallel safety classifier (FR5), quick exit (FR5.2), the emergency off switch (FR13.12), and **no image or file uploads**, which avoids the abuse-image risk. No age verification: accounts are 18+ by self-declaration and teens are anonymous, so there's nothing to gate. **Ask Anthropic whether a child-safety system prompt is available.** | Designed. Open: the public statement, and asking Anthropic about the system prompt |

Sources:
- 児童虐待の防止等に関する法律, official translation — [japaneselawtranslation.go.jp](https://www.japaneselawtranslation.go.jp/en/laws/download/4033/04/h12Aa000820303ja14.0_r2A41.pdf)
- Anthropic, guidelines for organizations serving minors (16 Mar 2026) — [support.claude.com](https://support.claude.com/en/articles/9307344-responsible-use-of-anthropic-s-models-guidelines-for-organizations-serving-minors)
- Anthropic, child safety guidance for developers (26 Jun 2026) — [support.claude.com](https://support.claude.com/en/articles/15591275-child-safety-guidance-for-developers)
- Anthropic, Usage Policy — [anthropic.com/aup](https://www.anthropic.com/aup)

---

## 4. Telecommunications, consumers, accessibility

| ID | Obligation | How it applies to Hidamari | What we do | Status |
|---|---|---|---|---|
| L13 | **Notice of data sent to third parties from the user's browser** (外部送信規律, 電気通信事業法27条の12): services covered must tell users what the page sends to third parties (analytics, tags, cookies). | It's unclear whether Hidamari is a covered service (as an 電気通信事業者 or a 第3号事業). | Simplest: **no third-party tags or analytics.** Sign-in SDKs and push still send data, so publish a notice listing them either way. | **Open:** confirm whether it applies |
| L14 | **Reasonable accommodation for disabled users** (合理的配慮, 障害者差別解消法): mandatory for businesses since 1 April 2024. | Applies if Hidamari counts as a 事業者. An ongoing public service probably does. | WCAG 2.2 AA (NFR-U2), plus a contact point for accommodation requests. | Designed |
| L15 | **Terms of service and consumer protection** (消費者契約法): terms that fully exclude liability to consumers are void (8条 ⚠). | Any public service needs terms. | Write terms: not medical care, not a crisis service, the limits of check-ins (FR12). No clause that fully excludes liability. | **Open:** draft the terms |

Sources:
- MIC, explanation of the external transmission rules (外部送信規律) — [soumu.go.jp](https://www.soumu.go.jp/main_content/001099909.pdf)
- Cabinet Office, the amended disability discrimination act in force — [cao.go.jp](https://www.cao.go.jp/press/new_wave/20240520.html)
- 消費者契約法 — ⚠ add the official text link

---

## 5. Vendor terms

| ID | Vendor | What to check | Status |
|---|---|---|---|
| L16 | Anthropic | Commercial terms; data retention (30 days, longer if flagged) — [privacy.claude.com](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-commercial-api-data); whether to request zero data retention (D2) | Open |
| L17 | LINE Login | Developer terms, branding rules, required privacy policy URL, which scopes are allowed (in particular, whether `openid` alone is enough, per 03 §5) | Open ⚠ read |
| L18 | Sign in with Apple | Developer terms for using it on the web; "Hide My Email" handling | Open ⚠ read |
| L19 | Google Sign-In | Terms and branding rules; OAuth app verification | Open ⚠ read |
| L20 | Hosting and DB (AWS Tokyo, designed in Terraform; **not deployed**, since Hidamari is a portfolio project) | Data region, data processing terms, the country for the overseas-transfer notice (L5). Only applies if Hidamari is ever launched. | Open (only if launched) |

---

## 6. Questions for a legal professional

1. **L1a:** Does passing anonymous chat text through our server to Anthropic, without storing it, count as "obtaining" sensitive personal data? What notice or consent is needed?
2. **L10:** Do any features, especially FR12 (small next steps) and teen mode, risk Hidamari being treated as a medical device program? How should we word them?
3. **L11:** Hidamari can't identify a child who discloses abuse. Is helping the child contact 110 / 189 themselves (FR13.11) acceptable, and does any reporting duty fall on an operator who can't identify the child? Please also confirm 7条 (reporter confidentiality), 2条 (psychological abuse) and APPI 27条1項3号.
4. **L8:** Once the under-16 rules are amended, can under-16s still use Hidamari anonymously with no data stored?
5. **L13:** Is Hidamari covered by the external transmission rules?
6. **L15:** Which disclaimers are valid for a free, non-medical support service?
7. **General:** What is the operator's liability if a user comes to harm after using Hidamari?
7a. **L11a:** If a user says they want to hurt a specific person, or describes a plan for mass violence such as a school attack, does any duty to warn or report fall on the operator? Anonymous chats keep nothing and can't be traced; a signed-in adult's conversation is stored, encrypted, for 90 days and linked to a sign-in ID (ADR 0009). Confirm there's no Japanese equivalent of the US Tarasoff rule, and the negligence exposure under 民法709条.
8. **Consent proof after deletion (entity decision E1):** when a user deletes everything, we keep a minimal ConsentProof (a keyed one-way hash of their sign-in ID, the document version, and the date). Anyone holding the key could check whether a given sign-in ID once had an account, so we treat it as pseudonymous personal data. The proof also records the language the consent screen was shown in, the 18+ confirmation, and which hashing key was used (so the key can be rotated). Is keeping it allowed, is it required, and how long should we keep it? Until answered, proofs are kept and nothing deletes them.
8a. **Stored conversations (ADR 0009):** when a signed-in adult's stored conversation describes abuse of a child they know, does 児童虐待防止法6条 apply to the operator, given that no person reads stored conversations? How should law-enforcement requests (捜査関係事項照会) for stored conversations be handled? And is answering 開示・訂正 requests through a contact point, with no self-service screen, enough (L7)?
9. **Model training (L16):** confirm that Anthropic's commercial terms don't allow training on our API inputs and outputs.

---

## Audit log

Every review adds a row. **CI requires a row whose date matches `last_reviewed`.**

| Date | Reviewer | Scope | Result |
|---|---|---|---|
| 2026-12-10 | Claude (AI draft) | First draft from primary sources: APPI, 医師法, 薬機法 guideline, 児童虐待防止法, 電気通信事業法, 障害者差別解消法, Anthropic policies | Draft. Needs review by the owner and a legal professional. 14 items Open. |
