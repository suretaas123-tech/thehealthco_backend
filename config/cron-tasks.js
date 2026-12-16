'use strict';

const axios = require('axios');

let newsletterRunning = false;


const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const SENDER_EMAIL = 'thehealthco@thehealthco.info';
const SENDER_NAME = 'The Healthco';
const SUBJECT = "Today's Healthco News";

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const escapeHtml = (value = '') =>
  String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);

const isValidEmail = (email) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const getImageUrl = (article) => {
  const image = article.featuredImage?.url;

  if (!image) {
    return 'https://.info/logo.png';
  }

  if (/^https?:\/\//i.test(image)) {
    return image;
  }

  return `https://api..info${
    image.startsWith('/') ? '' : '/'
  }${image}`;
};


module.exports = {
  '30 13 * * *': async ({ strapi }) => {

    if (newsletterRunning) {
      console.log('⚠️ Newsletter already running - skipping.');
      return;
    }

    newsletterRunning = true;

    try {

      console.log('======================================');
      console.log('Running Daily Newsletter...');
      console.log('Cron started:', new Date());

      // ==========================================
      // 1. CHECK BREVO API KEY
      // ==========================================

      const brevoApiKey = process.env.BREVO_API_KEY;

      if (!brevoApiKey) {
        throw new Error('BREVO_API_KEY is missing in environment variables.');
      }

      // ==========================================
      // 2. GET PUBLISHED + UNSENT ARTICLES
      // ==========================================

      let articles = await strapi.db
        .query('api::article.article')
        .findMany({
          where: {
            publishedAt: {
              $notNull: true,
            },
            newsletterSent: false,
          },

          orderBy: {
            publishedAt: 'asc',
          },

          populate: {
            featuredImage: true,
            category: true,
          },
        });

      console.log('UNSENT PUBLISHED ARTICLES:', articles.length);

      if (!articles.length) {
        console.log('❌ NO UNSENT PUBLISHED ARTICLES - NO EMAIL');
        return;
      }

      // ==========================================
      // 3. ONE-MINUTE COLLECTION WINDOW
      // ==========================================

      console.log('⏳ Waiting 1 minute to collect articles...');

      await sleep(60 * 1000);

      // ==========================================
      // 4. RE-FETCH ARTICLES
      // ==========================================

      articles = await strapi.db
        .query('api::article.article')
        .findMany({
          where: {
            publishedAt: {
              $notNull: true,
            },
            newsletterSent: false,
          },

          orderBy: {
            publishedAt: 'asc',
          },

          populate: {
            featuredImage: true,
            category: true,
          },
        });

      console.log('FINAL UNSENT ARTICLES:', articles.length);

      if (!articles.length) {
        console.log('❌ NO UNSENT ARTICLES AFTER WAIT');
        return;
      }

      // ==========================================
      // 5. LOG ARTICLES
      // ==========================================

      articles.forEach((article) => {
        console.log({
          id: article.id,
          documentId: article.documentId,
          title: article.title,
          slug: article.slug,
          publishedAt: article.publishedAt,
          newsletterSent: article.newsletterSent,
        });
      });

      // ==========================================
      // 6. GET ONLY SUBSCRIBED USERS
      // ==========================================

      const subscribers = await strapi.db
        .query('api::newsletter-subscriber.newsletter-subscriber')
        .findMany({
          where: {
            newsletter_status: 'subscribed',
          },
        });

      // Remove duplicate email addresses
      const uniqueSubscribers = [
        ...new Map(
          subscribers
            .filter((subscriber) =>
              isValidEmail(
                String(subscriber.email || '').trim()
              )
            )
            .map((subscriber) => [
              String(subscriber.email).trim().toLowerCase(),
              subscriber,
            ])
        ).values(),
      ];

      console.log('TOTAL SUBSCRIBERS:', subscribers.length);
      console.log('VALID UNIQUE SUBSCRIBERS:', uniqueSubscribers.length);

      if (!uniqueSubscribers.length) {
        console.log('❌ NO VALID SUBSCRIBERS - NO EMAIL');
        return;
      }

      // ==========================================
      // 7. CREATE ARTICLE CARDS
      // ==========================================

      const articleListParts = [];

      for (const article of articles) {

        const imageUrl = escapeHtml(getImageUrl(article));

        const category = escapeHtml(
          article.category?.name || 'Healthco News'
        );

        const title = escapeHtml(
          article.title || 'Latest Healthco News'
        );

        const articleUrl =
          `https://thehealthco.info/${encodeURIComponent(article.slug || '')}`;

        articleListParts.push(`

<table
  width="100%"
  cellpadding="0"
  cellspacing="0"
  border="0"
  style="
    border:1px solid #e5e7eb;
    background:#ffffff;
    margin-bottom:25px;
  "
>

<tr>

<td
  width="30%"
  valign="top"
  style="padding:15px;"
>

<img
  src="${imageUrl}"
  width="180"
  alt="${title}"
  style="
    display:block;
    width:180px;
    height:auto;
    border:0;
    outline:none;
    text-decoration:none;
  "
>

</td>

<td
  width="70%"
  valign="top"
  style="padding:20px;"
>

<div
  style="
    background:#DBEAFE;
    color:#0B5E94;
    padding:6px 12px;
    font-family:Arial,sans-serif;
    font-size:12px;
    font-weight:bold;
    display:inline-block;
  "
>
${category}
</div>

<h2
  style="
    margin:15px 0 10px 0;
    color:#13294B;
    font-family:Arial,sans-serif;
    font-size:19px;
    line-height:25px;
  "
>
${title}
</h2>

<table
  cellpadding="0"
  cellspacing="0"
  border="0"
>

<tr>

<td
  bgcolor="#0B5E94"
  style="padding:10px 18px;"
>

<a
  href="${escapeHtml(articleUrl)}"
  style="
    color:#ffffff;
    font-family:Arial,sans-serif;
    font-size:14px;
    font-weight:bold;
    text-decoration:none;
    display:inline-block;
  "
>
Read More
</a>

</td>

</tr>

</table>

</td>

</tr>

</table>

        `);
      }

      const articleList = articleListParts.join('');

      // ==========================================
      // 8. CREATE ORIGINAL EMAIL TEMPLATE
      // ==========================================

      const html = `

<!DOCTYPE html>

<html>

<head>

<meta
  http-equiv="Content-Type"
  content="text/html; charset=UTF-8"
>

<meta
  name="viewport"
  content="width=device-width, initial-scale=1.0"
>

<title>Today's Healthco News</title>

</head>

<body
  style="
    margin:0;
    padding:0;
    background:#f4f6f9;
    font-family:Arial,sans-serif;
  "
>

<table
  width="100%"
  cellpadding="0"
  cellspacing="0"
  border="0"
  style="background:#f4f6f9;"
>

<tr>

<td
  align="center"
  style="padding:30px 10px;"
>

<table
  width="700"
  cellpadding="0"
  cellspacing="0"
  border="0"
  style="
    width:100%;
    max-width:700px;
    background:#ffffff;
  "
>

<tr>

<td
  align="center"
  bgcolor="#004B9A"
  style="
    background:#004B9A;
    padding:30px 20px;
  "
>

<h1
  style="
    margin:0;
    color:#ffffff;
    font-family:Arial,sans-serif;
    font-size:42px;
    line-height:48px;
  "
>
Today's Healthco News
</h1>

<p
  style="
    margin:10px 0 0 0;
    color:#ffffff;
    font-family:Arial,sans-serif;
    font-size:15px;
    line-height:26px;
  "
>
All the latest articles from Healthco, in one place.
</p>

</td>

</tr>

<tr>

<td
  style="
    padding:30px;
    background:#ffffff;
  "
>

${articleList}

</td>

</tr>

</table>

</td>

</tr>

</table>

</body>

</html>

`;

      console.log('TOTAL ARTICLES IN ONE EMAIL:', articles.length);
      console.log('HTML LENGTH:', html.length);

      // ==========================================
      // 9. SEND ONE EMAIL PER SUBSCRIBER
      // ==========================================

let allEmailsSent = true;
let successfulEmails = 0;
let failedEmails = 0;

for (const subscriber of uniqueSubscribers) {

  const email = String(subscriber.email)
    .trim()
    .toLowerCase();

  try {

    console.log('📧 Sending newsletter to:', email);

    const response = await axios.post(
      BREVO_URL,
      {
        sender: {
          name: SENDER_NAME,
          email: SENDER_EMAIL,
        },
        to: [{ email }],
        subject: SUBJECT,
        htmlContent: html,
      },
      {
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': brevoApiKey,
        },
        timeout: 30000,
      }
    );

    if (response.status !== 201 || !response.data?.messageId) {
      throw new Error(
        `Unexpected Brevo response: ${JSON.stringify(response.data)}`
      );
    }

    successfulEmails++;

    console.log('✅ BREVO ACCEPTED:', email);
    console.log('MESSAGE ID:', response.data.messageId);

  } catch (error) {

    allEmailsSent = false;
    failedEmails++;

    console.error('❌ EMAIL FAILED:', email);
    console.error('BREVO STATUS:', error.response?.status);

    console.error(
      'BREVO ERROR:',
      JSON.stringify(
        error.response?.data || error.message,
        null,
        2
      )
    );

  }

  await sleep(500);

} // IMPORTANT: closes subscriber loop

console.log('SUCCESSFUL EMAILS:', successfulEmails);
console.log('FAILED EMAILS:', failedEmails);

      if (allEmailsSent && successfulEmails === uniqueSubscribers.length) {

        console.log('✅ ALL BREVO REQUESTS ACCEPTED');

        for (const article of articles) {

          await strapi.entityService.update(
            'api::article.article',
            article.id,
            {
              data: {
                newsletterSent: true,
                newsletterSentAt: new Date(),
              },
            }
          );

          console.log(
            '✅ MARKED NEWSLETTER SENT:',
            article.id,
            article.title
          );

        }

        console.log('✅ ALL ARTICLES MARKED TRUE');

      } else {

        console.log('❌ SOME EMAILS FAILED');
        console.log('❌ ARTICLES REMAIN NEWSLETTER SENT = FALSE');
        console.log('❌ FAILED RECIPIENTS WILL NEED RETRY');

      }

    } catch (error) {

      console.error('❌ NEWSLETTER ERROR:');

      console.error(
        error.response?.data ||
        error.message ||
        error
      );

    } finally {

      newsletterRunning = false;

      console.log('Newsletter cron finished.');
      console.log('======================================');

    }
  },
};
