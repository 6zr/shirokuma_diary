const core = require("@actions/core");
const fs = require('fs');
const path = require('path'); // pathモジュールを追加
const Mastodon = require('mastodon-api'); // 例としてmastodon-apiライブラリを使用
const kuromoji = require('kuromoji');
const OpenAI = require('openai');

const instanceUrl = process.env.MASTODON_INSTANCE_URL;
const accessToken = process.env.MASTODON_ACCESS_TOKEN;
const shirokumaEngineUser = process.env.SHIROKUMA_ENGINE_USER;
const shirokumaEnginePassword = process.env.SHIROKUMA_ENGINE_PASSWORD;
const openaiApikey = process.env.OPENAI_APIKEY;

// 実際に使うモデル名をActionsのログに残す
function pickModel(label, model) {
    console.log(`${label} model: ${model}`);
    return model;
}

// 語尾の「ワン」に引っ張られて画像に犬が描かれるのを防ぐため、画像生成に渡す日記からは「ワン」を除去する。
// 「ワンピース」「ワンルーム」のような語は壊さないよう、後ろにカタカナが続く場合は除去しない。
function stripWan(text) {
    return text.replace(/(?:ワン)+(?![ァ-ヶー])/g, '');
}

// モデル名はボットごとに環境変数(GitHubのvars)で上書きできる。未設定・空文字ならデフォルトを使う
const DEFAULT_THEME_MODEL = 'gpt-5.4-nano';
const DEFAULT_INTERPRET_MODEL = 'gpt-5.4-mini';

const CONFIG = {
    shirokuma_bot: {
        accountId: '898916',
        bearId: '1',
        bearDirname: 'shirokuma_bot',
        imageModel: 'gpt-image-2',
        diaryPostfix: '\n\n...ってかんじの日だったワン',
        // 【プロンプト日本語訳】
        // 白い画用紙に3歳の幼児がクレヨンで描いた、とても素朴で不器用で拙い絵。
        // - 子供は日記のモチーフを描こうとしていますが手先が未熟なため、線は激しくふにゃふにゃと震え、形は大きく歪んで崩れています。
        // - クレヨンの色は輪郭線を大幅にはみ出し、白い塗り残しの隙間やザラザラしたクレヨン質感があります。
        // - 背景に意味のない落書き線や散らかりは描かず、非常に拙く不器用に描かれた日記のモチーフだけに集中してください。
        // - 文字、アルファベット、単語は一切描かないこと。犬も人間も絶対に描かないこと。
        // - 洗練された輪郭線、綺麗な塗り、整った対称的な形状は厳禁。本物の不器用で素朴な幼児のタッチにしてください。
        imagePromptPrefix: `A delightfully crude, clumsy, and primitive crayon drawing by a 3-year-old toddler on white paper.
- The child tried to draw the motifs from the diary, but lacks motor skills: lines are extremely wobbly, shaky, and all shapes are heavily distorted and crooked.
- Crayon coloring spills significantly outside the outlines, leaving lots of uncolored white gaps and rough crayon texture.
- Do NOT draw meaningless random scribble lines or scribbly messes in the background; focus on the diary motifs drawn very crudely and clumsily.
- Strictly NO text, letters, or words. NO dogs, NO humans.
- Strictly forbid polished outlines, neat coloring, or clean symmetrical shapes. Must look genuinely unskilled and primitive.`,
    },
    shirokumadadbot: {
        accountId: '899678',
        bearId: '2',
        bearDirname: 'shirokumadadbot',
        imageModel: 'gpt-image-1-mini',
        diaryPostfix: '\n\n...ってかんじの日でしたなワン',
        // 【日本語訳】
        // 絵日記用に、下記の日記から印象的な要素をいくつか選び、それらを融合した「ひとつの場面」を描いてください。
        // 絵が下手な素人が趣味で描いた油絵の雰囲気にすること。パースや比率が少し狂い、筆跡は粗く、色も少し濁っている。上手すぎる絵や整った静物画にしないこと。
        // コマ割りや複数の絵に分けず、1枚の絵の中に要素を混ぜ合わせ、ごちゃっとしたカオスな雰囲気にして構いません。全要素を盛り込む必要はありません。
        // 看板や貼り紙など、絵の一部としての文字らしきものは構いませんが、説明文やキャプションのような文字は入れないでください。
        // 日記の著者の姿と犬は絶対に描かないこと。絵や画面の中に描かれたものを含め、人間の顔は描かないこと。商品やパッケージは実在のブランドではなく架空のデザインにすること。
        imagePromptPrefix: '絵日記用に、下記の日記から印象的な要素をいくつか選び、それらを融合した「ひとつの場面」を描いてください。絵が下手な素人が趣味で描いた油絵の雰囲気にすること。パースや比率が少し狂い、筆跡は粗く、色も少し濁っている。上手すぎる絵や整った静物画にしないこと。コマ割りや複数の絵に分けず、1枚の絵の中に要素を混ぜ合わせ、ごちゃっとしたカオスな雰囲気にして構いません(全ての要素を盛り込む必要はありません)。看板や貼り紙など、絵の一部としての文字らしきものは構いませんが、説明文やキャプションのような文字は入れないでください。日記の著者の姿と犬は絶対に描かないこと。絵や画面の中に描かれたものを含め、人間の顔は描かないこと。商品やパッケージは実在のブランドではなく架空のデザインにすること。',
    },
    ochisou_bot: {
        accountId: '109289980042219018',
        bearId: '6',
        bearDirname: 'ochisou_bot',
        imageModel: 'gpt-image-1-mini',
        diaryPostfix: '\n\n...つまるところ〜ワン',
        imagePromptPrefix: '絵日記用に、下記の日記から特徴的な場面を幼児が色鉛筆でぐりぐりっと書いたような画風の絵にしてください。ただし日記の著者の姿も含め人間と犬は絶対に描かないこと。できるだけ文字も書かないこと。',
    },
};
const config = CONFIG[process.env.BEAR_NAME];

// タイムゾーンをJSTに固定して日付を取得する
const diaryDateEnv = process.env.DIARY_DATE; // "YYYY-MM-DD"形式を想定
let year, month, day;

if (diaryDateEnv) {
    [year, month, day] = diaryDateEnv.split('-');
} else {
    // 'sv-SE' (スウェーデン) ロケールを指定すると "YYYY-MM-DD HH:mm:ss" 形式でJST現在日時が取得できます
    const jstStr = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Tokyo' });
    const [datePart, timePart] = jstStr.split(' ');
    [year, month, day] = datePart.split('-');
    const hour = parseInt(timePart.split(':')[0], 10);

    // 朝8時前なら前日の日記とする
    if (hour < 8) {
        // Date.UTCを使ってサーバーのタイムゾーンに影響されずに安全に1日戻す
        const d = new Date(Date.UTC(year, month - 1, day));
        d.setUTCDate(d.getUTCDate() - 1);
        year = String(d.getUTCFullYear());
        month = String(d.getUTCMonth() + 1).padStart(2, '0');
        day = String(d.getUTCDate()).padStart(2, '0');
    }
}

// 確定した (year, month, day) から環境非依存の UTC Date を作成して曜日を取得
// （Date.UTC と timeZone: 'UTC' を組合わせることで、GitHub Actions等のUTCサーバー環境での曜日のズレを防ぎます）
const dateObj = new Date(Date.UTC(year, month - 1, day));
const dayOfWeek = new Intl.DateTimeFormat('ja-JP', { weekday: 'short', timeZone: 'UTC' }).format(dateObj);
const shortDayOfWeek = dayOfWeek.replace('曜日', ''); // '月曜日' -> '月'
const TODAY = `${year}/${month}/${day}(${shortDayOfWeek})`;

// マルコフ連鎖の実装========================================
class Markov {
    constructor(n) {
        this.data = {};
    }
    add(words) {
        for(var i = 0; i <= words.length; i++) {
            var now = words[i];
            if(now === undefined) { now = null };
            var prev = words[i - 1];
            if(prev === undefined) { prev = null };
            if(this.data[prev] === undefined) {
                this.data[prev] = [];
            }
            this.data[prev].push(now);
        }
    }
    sample(word) {
        var words = this.data[word];
        if(words === undefined) { words = []; }
        return words[Math.floor(Math.random() * words.length)];
    }
    make() {
        var sentence = [];
        var word = this.sample(null);
        while(word) {
            sentence.push(word);
            word = this.sample(word);
        }
        return sentence.join('');
    }
}
// /マルコフ連鎖の実装========================================

function escapeHtml(str) {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

(async () => {

    const M = new Mastodon({
        access_token: accessToken,
        api_url: `https://${instanceUrl}/api/v1/`
    });

    const mastodonResponse = await new Promise((resolve, reject) => {
        M.get(`accounts/${config.accountId}/statuses`, {limit: 40})
            .then(response => resolve(response))
            .catch(error => {
                console.error('Error downloading timeline:', error);
                // エラーの詳細を出力
                if (error.response) {
                    console.error('Mastodon API Error Status:', error.response.status);
                    console.error('Mastodon API Error Data:', error.response.data);
                }
                process.exit(1);
                reject(error)
            });
    });

    const nowDate = new Date();
    const oneDayAgo = new Date(nowDate.getTime() - (24 * 60 * 60 * 1000)); // 24時間前

    const contents = mastodonResponse.data
        .filter(status => {
            const createdAt = new Date(status.created_at);
            return createdAt >= oneDayAgo;
        })
        .map(status => {
            if (status == null || status.content == null) {
                return '';
            }
            return status.content
                .replace(/<.+?>/g, '')
                .replace(/@[a-zA-Z0-9_\-]+\s/g, '')
                .replace(/http.*$/g, '')
        });
    const contentsText = contents.join('\n');

    const engineLoginResponse = await fetch(`http://api.6zr.info/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify({
            username: shirokumaEngineUser,
            password: shirokumaEnginePassword,
        }),
    });
    const cookie = engineLoginResponse.headers.get('set-cookie');

    const res = await fetch(`http://api.6zr.info/manage/bear/${config.bearId}/keyword_used_at/today`, {
        method: 'GET',
        headers: {
            'Accept': 'application/json',
            'Cookie': cookie,
        }
    });
    const usedKeywords = await res.json();


    const markov = new Markov();
    const builder = kuromoji.builder({
        dicPath: 'node_modules/kuromoji/dict'
    });

    const tokenizer = await new Promise((resolve, reject) => {
        builder.build(function(err, builtTokenizer) {
            if (err) {
                console.error('Failed to build tokenizer:', err);
                process.exit(1);
                return reject(err);
            }
            resolve(builtTokenizer);
        });
    });

    const markovText = (() => {
        try {
            const lines = contentsText.split("\n"); // 一行ごとに分割
            lines.forEach(function(line) {
                const tokens = tokenizer.tokenize(line);
                const words = tokens.map(function(token) {
                    return token.surface_form;
                });
                markov.add(words);
            });

            // 10回くらい生成してみる
            const sentences = [];
            for(var n = 0; n < 10; n++) {
                const sentence = markov.make();
                const point = sentence.length < 15 ? '、' : '。';
                sentences.push(`${sentence}${point}`);
            }
            return sentences.join('');
        } catch (error) {
            console.error('Error processing timeline data with Kuromoji:', error);
            process.exit(1);
            return '';
        }
    })();

    const dataOutputDir = `./output/${config.bearDirname}/data`;
    if (!fs.existsSync(dataOutputDir)) {
        fs.mkdirSync(dataOutputDir, { recursive: true });
        console.log(`Directory created: ${dataOutputDir}`);
    }

    const contentsFilename = `contents.txt`;
    const contentsOutputPath = path.join(dataOutputDir, contentsFilename);
    fs.writeFileSync(contentsOutputPath, contentsText);
    console.log(`data saved to ${contentsOutputPath}`);

    const diaryOutputDir = `./output/${config.bearDirname}/diary`;
    if (!fs.existsSync(diaryOutputDir)) {
        fs.mkdirSync(diaryOutputDir, { recursive: true });
        console.log(`Directory created: ${diaryOutputDir}`);
    }

    const dateString = `${year}-${month}-${day}`;
    const diaryFilename = `${dateString}.html`; // .md から .html に変更
    const diaryOutputPath = path.join(diaryOutputDir, diaryFilename);

    const diary = `${markovText}${config.diaryPostfix}`;
    console.log(diary);

    const keywords = (usedKeywords || [])
        .map(x => ({
            keyword: x.keyword.name, 
            category: x.keyword.keywordCategory.code,
        }))
        .filter(x => !x.keyword.includes('{'))
        .map(x => `${x.category} => ${x.keyword}`)
        .join('\n');
    ;
    console.log(keywords);

    const client = new OpenAI({ apiKey: openaiApikey });

    // --- AIによる解釈文：支離滅裂なマルコフ文から「こんなことがあったようです」を読み解く ---
    let interpretation = '';
    try {
        const interpretResponse = await client.chat.completions.create({
            'model': pickModel('Interpretation', process.env.INTERPRET_MODEL || DEFAULT_INTERPRET_MODEL),
            'max_completion_tokens': 1024,
            'messages': [
                {
                    role: 'system',
                    // 【日本語訳】
                    // あなたは、支離滅裂な日記を読み解く assistant です。
                    // 日記はマルコフ連鎖で自動生成されたため、文が意味不明だったりつながっていなかったりします。
                    // その断片から、その日に実際にあったことを想像し、「〜があったようです」という調子で2〜3文にまとめてください。
                    // 断片にない出来事を大きく付け足さず、前置きや説明はつけないでください。
                    content: 'あなたは、支離滅裂な日記を読み解くアシスタントです。日記はマルコフ連鎖で自動生成されたため、文が意味不明だったりつながっていなかったりします。その断片から、その日に実際にあったことを想像し、「〜があったようです」という調子で2〜3文にまとめてください。断片にない出来事を大きく付け足さず、前置きや説明はつけないでください。',
                },
                {
                    role: 'user',
                    content: `次の日記から、何があった日なのかを読み解いてください。\n\"\"\"\n${markovText}\n\"\"\"`,
                },
            ],
        });
        interpretation = interpretResponse.choices?.[0]?.message?.content?.trim() || '';
        console.log(`Interpretation: ${interpretation}`);
    } catch (error) {
        console.error(`Interpretation failed for ${config.bearDirname}:`, error.message);
    }

    let imageCompletion = null;
    let imageSubject = ''; // 抽出した絵のテーマ（alt・HTMLコメントに使用）
    try {
        // --- Step 1: 日記から「絵にする主役（テーマ）」を1つだけ抽出する ---
        // とりあえず shirokuma_bot のみ実施。他のボットはこのステップをスキップしてそのまま渡す。
        imageSubject = stripWan(markovText); // フォールバック：抽出失敗時は日記テキストをそのまま使う
        if (config.bearDirname === 'shirokuma_bot') {
            const themeResponse = await client.chat.completions.create({
                'model': pickModel('Theme', process.env.THEME_MODEL || DEFAULT_THEME_MODEL),
                'max_completion_tokens' : 1024,
                'messages': [
                    {
                        role: 'system',
                        // 【日本語訳】
                        // あなたは日記の内容から絵日記に描く一番面白いモチーフを選ぶアシスタントです。
                        // 英語の短い名詞句（5〜10語以内）で1つだけ答えてください。
                        // 説明不要、文末の句読点なし。
                        // （日記テキストはマルコフ連鎖による自動生成のため、文が意味不明な場合があります。
                        //   それでも、絵として描けそうな具体的な名詞や情景を最大限探してください。）
                        content: 'You are a creative assistant that picks the single most visually interesting subject from a diary entry to illustrate. Reply in English with one short noun phrase (5–10 words max). No explanation, no punctuation at the end. The diary text may be garbled or nonsensical (auto-generated by Markov chain). Even so, pick the most concrete and visually drawable noun or scene you can find.',
                    },
                    {
                        role: 'user',
                        // 【日本語訳】
                        // この日記の中から、絵として描くなら一番面白い場面やモノを1つ選んでください。
                        content: `Pick the ONE most visually interesting subject or scene from this diary entry to draw as a picture:\n"""\n${stripWan(markovText)}\n"""`,
                    },
                ],
            });
            const extracted = themeResponse.choices?.[0]?.message?.content?.trim();
            if (extracted) {
                imageSubject = extracted;
                console.log(`Image subject extracted: "${imageSubject}"`);
            }
        }

        // --- Step 2: 抽出したテーマで画像生成 ---
        // imagePromptPrefix（絵柄の指定）＋ 抽出したテーマ（主役）を組み合わせてプロンプトを構成
        imageCompletion = await client.images.generate({
            'model': pickModel('Image', process.env.IMAGE_MODEL || config.imageModel || 'gpt-image-1-mini'),
            'prompt': `${config.imagePromptPrefix}\nSubject to draw: ${imageSubject}`,
            size: '1024x1024',
            quality: 'low',
        });
    } catch (error) {
        console.error(`Image generation failed for ${config.bearDirname}:`, error.message);
    }

    const templatesDir = path.join(__dirname, 'templates');
    const destStylePath = path.join(diaryOutputDir, 'style.css');
    const destJsPath = path.join(diaryOutputDir, 'diary.js');
    if (!fs.existsSync(destStylePath) && fs.existsSync(path.join(templatesDir, 'style.css'))) {
        fs.copyFileSync(path.join(templatesDir, 'style.css'), destStylePath);
    }
    if (!fs.existsSync(destJsPath) && fs.existsSync(path.join(templatesDir, 'diary.js'))) {
        fs.copyFileSync(path.join(templatesDir, 'diary.js'), destJsPath);
    }

    let htmlOutput = `
<!DOCTYPE html>
<html lang="ja">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${TODAY} - ${config.bearDirname}の日記</title>
    <link rel="stylesheet" href="style.css">
    <script src="diary.js"></script>
    <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&display=swap" rel="stylesheet">
</head>
<body class="page-diary">
    <h1>${config.bearDirname}の日記</h1>
    <div class="diary-content">
        <div class="diary-date">${TODAY}</div>
        <div class="diary-text">${diary}</div>
`;

    if (interpretation) {
        htmlOutput += `
        <div class="diary-interpretation">
            <div class="diary-interpretation-label">AIによる解釈</div>
            <div class="diary-interpretation-text">${escapeHtml(interpretation)}</div>
        </div>
`;
    }

    if (imageCompletion && imageCompletion.data != null && imageCompletion.data.length > 0) {
        const imageFilename = `${dateString}.png`;
        const imageOutputPath = path.join(diaryOutputDir, imageFilename);
        fs.writeFileSync(imageOutputPath, imageCompletion.data[0]['b64_json'], { encoding: "base64" });
        htmlOutput += `
        <!-- image-subject: ${imageSubject} -->
        <div class="diary-image">
            <img width="360px" src="${imageFilename}" alt="${imageSubject}">
        </div>
    `;
    } else {
        htmlOutput += `
        <div class="diary-image" style="color: var(--comment); font-size: 0.8em; margin-top: 2em;">
            （今日の画像はありませんでした）
        </div>
    `;
    }

    htmlOutput += `
    </div>
    <div class="back-link">
        <a href="../../index.html">トップページに戻る</a>
    </div>
</body>
</html>
`;

    fs.writeFileSync(diaryOutputPath, htmlOutput);
})();
