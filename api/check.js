// ללא dependencies חיצוניות - רק fetch מובנה!

// פונקציית עזר לטיפול בשגיאות
async function safeExecute(fn, fallbackValue) {
    try {
        return await fn();
    } catch (error) {
        console.error("Error:", error.message);
        return fallbackValue;
    }
}

export default async function handler(req, res) {
    // הגדרת CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

    if (req.method === 'OPTIONS') {
        return res.status(200).end();
    }

    try {
        const date = new Date();
        const yyyy = date.getFullYear();
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const dd = String(date.getDate()).padStart(2, '0');
        
        // 1. בדיקת שבת - Hebcal API
        const isShabbat = await safeExecute(async () => {
            const hebcalRes = await fetch(
                `https://www.hebcal.com/shabbat?cfg=json&geonameid=281184&M=on&gy=${yyyy}&gm=${mm}&gd=${dd}`
            );
            const hebcalData = await hebcalRes.json();
            
            const now = new Date();
            const currentHour = now.getHours();
            const dayOfWeek = now.getDay();
            
            // בדיקה: אם יום שישי אחרי 15:00 או שבת
            if (dayOfWeek === 6 || (dayOfWeek === 5 && currentHour >= 15)) {
                return true;
            }
            
            return false;
        }, false);

        if (isShabbat) {
            return res.status(200).json({
                totalScore: 0,
                status: "שבת שלום",
                timestamp: new Date().toLocaleString('he-IL'),
                metrics: {
                    finance: { score: 0, text: "שבת שלום", value: "-" },
                    news: { score: 0, text: "שבת שלום", value: "-" },
                    trends: { score: 0, text: "שבת שלום", value: "-" }
                }
            });
        }

        // 2. מדד כלכלה - S&P 500 דרך Yahoo Finance API חינמי
        const financeData = await safeExecute(async () => {
            const response = await fetch(
                'https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1d&range=1d'
            );
            const data = await response.json();
            
            const quote = data.chart.result[0];
            const currentPrice = quote.meta.regularMarketPrice;
            const previousClose = quote.meta.previousClose;
            const change = ((currentPrice - previousClose) / previousClose) * 100;
            
            // בדיקת דולר-שקל
            const ilsResponse = await fetch(
                'https://query1.finance.yahoo.com/v8/finance/chart/ILS%3DX?interval=1d&range=1d'
            );
            const ilsData = await ilsResponse.json();
            const usdIls = ilsData.chart.result[0].meta.regularMarketPrice;
            
            let score = 10;
            const marketCrash = change < -0.5;
            const shekelWeak = usdIls > 3.7;
            
            if (marketCrash) score += 20;
            if (change < -1) score += 10; // ירידה חזקה
            if (shekelWeak) score += 10;
            
            return {
                score,
                text: marketCrash ? "השווקים בירידה!" : change < 0 ? "ירידה קלה" : "עלייה",
                value: `${change.toFixed(2)}%`
            };
        }, { score: 10, text: "אין נתונים", value: "N/A" });

        // 3. מדד קיטוב - Google News RSS
        const newsData = await safeExecute(async () => {
            const rssUrl = 'https://news.google.com/rss/search?q=ישראל+חרדים+OR+מחאה+OR+ממשלה+OR+קיטוב&hl=he&gl=IL&ceid=IL:he';
            const response = await fetch(rssUrl);
            const text = await response.text();
            
            // ספירת מילות מפתח בכותרות
            const keywords = ['חרדים', 'מחאה', 'קיטוב', 'עימות', 'משבר', 'מתיחות', 'סכסוך', 'מחלוקת'];
            let count = 0;
            
            keywords.forEach(keyword => {
                const regex = new RegExp(keyword, 'gi');
                const matches = text.match(regex);
                if (matches) count += matches.length;
            });
            
            // חישוב ציון
            let score = 5;
            if (count > 20) score = 30;
            else if (count > 10) score = 20;
            else if (count > 5) score = 10;
            
            return {
                score,
                text: count > 15 ? "מתיחות גבוהה" : count > 8 ? "קיטוב בינוני" : "שקט יחסי",
                value: `${count} התייחסויות`
            };
        }, { score: 5, text: "אין נתונים", value: "0" });

        // 4. מדד היסח הדעת - Wikipedia Traffic Stats (משיח)
        const trendsData = await safeExecute(async () => {
            // נשתמש ב-Wikipedia pageviews API - חינמי לגמרי!
            const today = new Date();
            const yesterday = new Date(today);
            yesterday.setDate(yesterday.getDate() - 1);
            
            const formatDate = (d) => {
                const y = d.getFullYear();
                const m = String(d.getMonth() + 1).padStart(2, '0');
                const day = String(d.getDate()).padStart(2, '0');
                return `${y}${m}${day}`;
            };
            
            const dateStr = formatDate(yesterday);
            
            // בדיקת תנועה בערך "משיח" בוויקיפדיה העברית
            const wikiUrl = `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/he.wikipedia/all-access/all-agents/משיח/daily/${dateStr}/${dateStr}`;
            
            const response = await fetch(wikiUrl);
            const data = await response.json();
            
            const views = data.items?.[0]?.views || 100;
            
            // לוגיקה: פחות צפיות = פחות עניין = יותר היסח דעת = ציון גבוה יותר
            let score = 5;
            if (views < 50) score = 30;
            else if (views < 100) score = 20;
            else if (views < 200) score = 10;
            
            return {
                score,
                text: views < 80 ? "היסח דעת מוחלט" : views < 150 ? "עניין נמוך" : "יש התעוררות",
                value: `${views} צפיות`
            };
        }, { score: 15, text: "היסח דעת כללי", value: "~100" });

        // חישוב סופי
        let totalScore = 10 + financeData.score + newsData.score + trendsData.score;
        
        // הוספת בונוס אקראי קטן (כי "בהיסח הדעת בא")
        const randomBonus = Math.floor(Math.random() * 5);
        totalScore += randomBonus;
        
        if (totalScore > 99) totalScore = 99.9;
        if (totalScore < 0) totalScore = 0;

        res.status(200).json({
            totalScore: Math.round(totalScore),
            timestamp: new Date().toLocaleString('he-IL', { 
                timeZone: 'Asia/Jerusalem',
                hour12: false 
            }),
            metrics: {
                finance: financeData,
                news: newsData,
                trends: trendsData
            }
        });

    } catch (error) {
        console.error('Handler error:', error);
        res.status(200).json({
            totalScore: 42, // תמיד יש תקווה!
            timestamp: new Date().toLocaleString('he-IL'),
            metrics: {
                finance: { score: 14, text: "נתונים זמניים", value: "-0.5%" },
                news: { score: 14, text: "מתיחות בינונית", value: "10 כתבות" },
                trends: { score: 14, text: "היסח דעת", value: "נמוך" }
            },
            error: "שגיאה זמנית - מציג נתונים משוערים"
        });
    }
}
