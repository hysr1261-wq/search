const axios = require('axios');
const fs = require('fs');

async function debugScrape(keyword) {
  const url = `https://www.threads.net/search?q=${encodeURIComponent(keyword)}`;
  console.log(`Testing URL: ${url}`);

  try {
    const response = await axios.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-Ch-Ua': '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
        'Sec-Ch-Ua-Mobile': '?0',
        'Sec-Ch-Ua-Platform': '"macOS"',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
        'Upgrade-Insecure-Requests': '1'
      }
    });

    console.log('Status Code:', response.status);
    console.log('Final URL:', response.request.res.responseUrl);
    
    const html = response.data;
    fs.writeFileSync('debug_output.html', html);
    console.log('HTML saved to debug_output.html');

    if (html.includes('login')) {
      console.log('Detected login redirect or login requirement.');
    }
    
    // Look for JSON data
    const match = html.match(/{"require":\[\["ScheduledServerJS",.*?\]\]}/);
    if (match) {
      console.log('Found structured data script!');
    } else {
      console.log('No structured data script found.');
    }

  } catch (err) {
    console.error('Error during scrape:', err.message);
    if (err.response) {
      console.log('Response Status:', err.response.status);
    }
  }
}

debugScrape('移民署');
