const express = require('express');
const cors = require('cors');
const axios = require('axios');
const puppeteer = require('puppeteer');
const cron = require('node-cron');
const Fuse = require('fuse.js');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── Data paths ──────────────────────────────────────────────
const CONFIG_PATH = path.join(__dirname, 'data', 'config.json');
const RESULTS_PATH = path.join(__dirname, 'data', 'results.json');

// ─── Helpers ─────────────────────────────────────────────────
function loadJSON(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch (e) {
    console.error(`Error loading ${filePath}:`, e.message);
  }
  return fallback;
}

function saveJSON(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

function getConfig() {
  return loadJSON(CONFIG_PATH, {
    keywords: [],
    lineChannelToken: '',
    lineUserId: '',
    cronInterval: '*/30 * * * *',
    fuzzyThreshold: 0.4,
  });
}

function getResults() {
  return loadJSON(RESULTS_PATH, []);
}

// ─── Threads Scraper ─────────────────────────────────────────
async function scrapeThreads(keyword) {
  const results = [];
  const isUserQuery = keyword.trim().startsWith('@');
  const searchUrl = isUserQuery 
    ? `https://www.threads.net/${keyword.trim()}`
    : `https://www.threads.net/search?q=${encodeURIComponent(keyword)}&serp_type=default`;

  let browser;
  try {
    browser = await puppeteer.launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
    
    console.log(`[Scraper] Navigating to ${searchUrl}...`);
    await page.goto(searchUrl, { waitUntil: 'networkidle2', timeout: 30000 });
    
    // Wait for initial render
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Scroll down a few times to load more results ("大量撈出")
    console.log(`[Scraper] Scrolling to load more posts...`);
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await new Promise(resolve => setTimeout(resolve, 1500));
    }

    const posts = await page.evaluate(() => {
      const extracted = [];
      const authorLinks = Array.from(document.querySelectorAll('a[href^="/@"]'));
      
      const postContainers = new Set();
      authorLinks.forEach(link => {
        let current = link.parentElement;
        for (let i = 0; i < 8; i++) {
          if (!current) break;
          // Most Threads post containers have a 'time' tag for the post date.
          if (current.querySelector('time')) {
            postContainers.add(current);
            break;
          }
          current = current.parentElement;
        }
      });

      postContainers.forEach(container => {
        const timeEl = container.querySelector('time');
        const authorLink = container.querySelector('a[href^="/@"]');
        
        let text = '';
        const spans = Array.from(container.querySelectorAll('span'));
        // The actual post text usually sets dir="auto"
        const textSpans = spans.filter(s => s.getAttribute('dir') === 'auto' && s.textContent.trim().length > 5);
        if (textSpans.length > 0) {
           text = textSpans.map(s => s.textContent.trim()).join(' ');
        } else {
           text = container.innerText.substring(0, 500); // Fallback
        }

        if (text && text.length > 10 && authorLink) {
          const authorMatch = authorLink.getAttribute('href').match(/\/@([\w.]+)/);
          const author = authorMatch ? authorMatch[1] : 'Unknown';
          
          let timestamp = new Date().toISOString();
          if (timeEl && timeEl.getAttribute('datetime')) {
             timestamp = timeEl.getAttribute('datetime');
          }

          let engagement = 0;
          const numberSpans = Array.from(container.querySelectorAll('span')).filter(s => {
            const txt = s.textContent.trim();
            return /^[0-9]+(\.[0-9]+)?([KkM萬千])?$/.test(txt);
          });
          
          numberSpans.forEach(s => {
             let valStr = s.textContent.trim().toUpperCase();
             let mult = 1;
             if (valStr.endsWith('K') || valStr.endsWith('千')) { mult = 1000; valStr = valStr.slice(0, -1); }
             if (valStr.endsWith('M')) { mult = 1000000; valStr = valStr.slice(0, -1); }
             if (valStr.endsWith('萬')) { mult = 10000; valStr = valStr.slice(0, -1); }
             let val = parseFloat(valStr) * mult;
             if (!isNaN(val)) engagement += val;
          });

          let postUrl = '';
          const allLinks = Array.from(container.querySelectorAll('a'));
          for (const a of allLinks) {
            const h = a.getAttribute('href') || '';
            if (h.includes('/post/')) {
              postUrl = a.href; // Get absolute URL
              // Prefer base post link over /media or /replies variations
              if (!h.includes('/media') && !h.includes('/reposts') && !h.includes('/replies')) {
                break;
              }
            }
          }

          extracted.push({
            text: text.substring(0, 1000),
            author: author,
            timestamp: timestamp,
            engagement: engagement,
            url: postUrl || window.location.href // fallback to search URL if not found
          });
        }
      });

      return extracted;
    });

    for (const p of posts) {
      results.push(p);
    }

    if (results.length === 0) {
       console.log(`[Scraper] No posts found for ${keyword}. The page might be locked, empty, or heavily obfuscated.\nCheck URL: ${page.url()}`);
    } else {
       console.log(`[Scraper] Found ${results.length} posts for ${keyword}`);
    }

  } catch (err) {
    console.error(`Scrape error for "${keyword}":`, err.message);
    results.push({
      text: `[爬取失敗] 搜尋 "${keyword}" 時發生錯誤: ${err.message}`,
      author: 'System',
      url: searchUrl,
      timestamp: new Date().toISOString(),
      error: true,
    });
  } finally {
    if (browser) await browser.close();
  }

  return results;
}

// ─── Keyword Matching ────────────────────────────────────────
function matchKeywords(posts, keywords, fuzzyThreshold) {
  const matched = [];

  for (const kw of keywords) {
    const { text: kwText, mode } = kw;
    const isUserMode = kwText.trim().startsWith('@');

    if (isUserMode) {
      const targetUser = kwText.trim().substring(1).toLowerCase();
      // Account match
      for (const post of posts) {
        if (post.author && post.author.toLowerCase() === targetUser) {
          matched.push({
            keyword: kwText,
            matchMode: '鎖定帳號',
            post,
            matchScore: 1,
          });
        }
      }
    } else if (mode === 'exact') {
      // Exact match
      for (const post of posts) {
        if (post.text && post.text.includes(kwText)) {
          matched.push({
            keyword: kwText,
            matchMode: '精準比對',
            post,
            matchScore: 1,
          });
        }
      }
    } else {
      // Fuzzy match using Fuse.js
      const fuse = new Fuse(posts, {
        keys: ['text'],
        threshold: fuzzyThreshold || 0.4,
        includeScore: true,
        minMatchCharLength: 2,
      });

      const fuseResults = fuse.search(kwText);
      for (const result of fuseResults) {
        matched.push({
          keyword: kwText,
          matchMode: '模糊比對',
          post: result.item,
          matchScore: (1 - result.score).toFixed(2),
        });
      }
    }
  }

  return matched;
}

// ─── Summarize ───────────────────────────────────────────────
function summarizePost(text, maxLen = 120) {
  if (!text) return '（無內容）';
  const cleaned = text.replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLen ? cleaned.substring(0, maxLen) + '...' : cleaned;
}

// ─── LINE Messaging API ──────────────────────────────────────
async function sendLineMessage(channelToken, userId, message) {
  if (!channelToken || !userId) {
    console.log('LINE Channel Token or User ID not set, skipping notification.');
    return false;
  }

  try {
    await axios.post(
      'https://api.line.me/v2/bot/message/push',
      {
        to: userId,
        messages: [
          {
            type: 'text',
            text: message,
          },
        ],
      },
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${channelToken}`,
        },
      }
    );
    console.log('LINE message sent successfully.');
    return true;
  } catch (err) {
    console.error('LINE Messaging API error:', err.response?.data || err.message);
    return false;
  }
}

function formatLineMessage(matchedResults) {
  if (matchedResults.length === 0) return null;

  let msg = `🔍 Threads 關鍵字監控報告\n⏰ ${new Date().toLocaleString('zh-TW')}\n`;
  msg += `📊 共找到 ${matchedResults.length} 筆匹配結果\n`;
  msg += '─'.repeat(20) + '\n';

  for (const result of matchedResults.slice(0, 5)) {
    msg += `\n🔑 關鍵字: ${result.keyword} (${result.matchMode})\n`;
    msg += `👤 作者: ${result.post.author}\n`;
    msg += `📝 摘要: ${summarizePost(result.post.text)}\n`;
    msg += `🔗 來源: ${result.post.url}\n`;
    msg += `📈 匹配度: ${(result.matchScore * 100).toFixed(0)}%\n`;
  }

  if (matchedResults.length > 5) {
    msg += `\n...還有 ${matchedResults.length - 5} 筆結果`;
  }

  return msg;
}

// ─── Core Search Logic ───────────────────────────────────────
async function runSearch() {
  const config = getConfig();
  if (!config.keywords || config.keywords.length === 0) {
    console.log('No keywords configured, skipping search.');
    return { matchedResults: [], totalPosts: 0 };
  }

  console.log(`[${new Date().toLocaleString('zh-TW')}] Starting search for ${config.keywords.length} keywords...`);

  let allPosts = [];
  const uniqueKeywords = [...new Set(config.keywords.map((k) => k.text))];

  for (const kwText of uniqueKeywords) {
    const posts = await scrapeThreads(kwText);
    allPosts = allPosts.concat(posts);
    // Rate limit between requests
    await new Promise((r) => setTimeout(r, 2000));
  }

  // De-duplicate
  const seen = new Set();
  allPosts = allPosts.filter((p) => {
    const key = p.text?.substring(0, 100);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  let matchedResults = matchKeywords(allPosts, config.keywords, config.fuzzyThreshold);

  const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
  const nowMs = Date.now();

  // 初步過濾掉內容太短或無效，或是超過一年的消息
  matchedResults = matchedResults.filter(r => {
    if (!r.post.text || r.post.text.length <= 5) return false;
    
    const postTime = new Date(r.post.timestamp || 0).getTime();
    if (nowMs - postTime > ONE_YEAR_MS) {
      return false; // Skip posts older than 1 year
    }
    return true;
  });

  // 排序：先比對engagement (推播迴響數) 降冪，再來是最新時間降冪
  matchedResults.sort((a, b) => {
    // 若兩個 engagement 差值大於一定程度才視為不同，否則看時間 (有時 engagement 是 0)
    const diff = (b.post.engagement || 0) - (a.post.engagement || 0);
    if (diff !== 0) return diff;
    
    // 若 engagement 一樣，比時間
    const timeA = new Date(a.post.timestamp || 0).getTime();
    const timeB = new Date(b.post.timestamp || 0).getTime();
    return timeB - timeA;
  });

  // 限制一次顯示出10個結果
  matchedResults = matchedResults.slice(0, 10);

  // Save results
  const history = getResults();
  const record = {
    id: Date.now(),
    timestamp: new Date().toISOString(),
    totalPosts: allPosts.length,
    matchedCount: matchedResults.length,
    matches: matchedResults,
  };
  history.unshift(record);
  // Keep last 50 records
  if (history.length > 50) history.length = 50;
  saveJSON(RESULTS_PATH, history);

  // Send LINE notification
  if (matchedResults.length > 0 && config.lineChannelToken && config.lineUserId) {
    const msg = formatLineMessage(matchedResults);
    if (msg) await sendLineMessage(config.lineChannelToken, config.lineUserId, msg);
  }

  console.log(`Search complete: ${allPosts.length} posts scraped, ${matchedResults.length} matches found.`);
  return { matchedResults, totalPosts: allPosts.length, record };
}

// ─── Cron Scheduler ──────────────────────────────────────────
let currentCronJob = null;

function startCron() {
  const config = getConfig();
  const interval = config.cronInterval || '*/30 * * * *';

  if (currentCronJob) {
    currentCronJob.stop();
    currentCronJob = null;
  }

  if (cron.validate(interval)) {
    currentCronJob = cron.schedule(interval, async () => {
      console.log('Cron job triggered...');
      await runSearch();
    });
    console.log(`Cron scheduled: ${interval}`);
  } else {
    console.error(`Invalid cron expression: ${interval}`);
  }
}

// ─── API Routes ──────────────────────────────────────────────
app.get('/api/config', (req, res) => {
  res.json(getConfig());
});

app.post('/api/config', (req, res) => {
  const config = req.body;
  saveJSON(CONFIG_PATH, config);
  // Restart cron with new interval
  startCron();
  res.json({ success: true, config });
});

app.post('/api/search', async (req, res) => {
  try {
    const result = await runSearch();
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/results', (req, res) => {
  const results = getResults();
  res.json(results);
});

app.post('/api/test-line', async (req, res) => {
  const { channelToken, userId } = req.body;
  const cfg = getConfig();
  const success = await sendLineMessage(
    channelToken || cfg.lineChannelToken,
    userId || cfg.lineUserId,
    '✅ Threads 爬蟲通知測試成功！\n您的 LINE Messaging API 已正確設定。'
  );
  res.json({ success });
});

// ─── Start Server ────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🚀 Threads Keyword Crawler running at http://localhost:${PORT}\n`);
  startCron();
});
