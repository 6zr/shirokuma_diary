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

// 絵にする題材を日記から絞り込むためのプロンプト。config.themeMode で選ぶ。
//  single  : 一番面白いモチーフを1つだけ選ぶ
//  elements: 絵にして面白い具体的なモノや情景を2〜3個選ぶ(日記が長くて要素が多いと、画像が詰め込みすぎになるため)
const THEME_PROMPTS = {
    single: {
        system: 'あなたは、日記の内容から絵日記に描く一番面白いモチーフを選ぶアシスタントです。日本語の短い名詞句(20文字以内)で1つだけ答えてください。説明は不要で、文末の句読点もつけないでください。日記はマルコフ連鎖で自動生成されたため、文が意味不明なことがあります。それでも、絵として描けそうな具体的な名詞や情景を最大限探してください。',
        user: (diary) => `次の日記の中から、絵として描くなら一番面白い場面やモノを1つだけ選んでください。\n\"\"\"\n${diary}\n\"\"\"`,
    },
    elements: {
        system: 'あなたは、日記から絵日記に描く題材を選ぶアシスタントです。日記はマルコフ連鎖で自動生成されたため、文が意味不明なことがあります。その中から、絵にして面白い具体的なモノや情景を2〜3個だけ選び、読点でつないで短く(全体で40文字以内)答えてください。説明は不要です。日記の文章をそのまま写さず、名詞を中心に選んでください。商品名・ブランド名・人名などの固有名詞は、一般的な呼び方に言い換えてください。',
        user: (diary) => `次の日記から、絵にする題材を選んでください。\n\"\"\"\n${diary}\n\"\"\"`,
    },
};

const CONFIG = {
    shirokuma_bot: {
        accountId: '898916',
        bearId: '1',
        bearDirname: 'shirokuma_bot',
        themeMode: 'single',
        imageModel: 'gpt-image-2',
        diaryPostfix: '\n\n...ってかんじの日だったワン',
        imagePromptPrefix: '白い画用紙に、3歳の幼児がクレヨンで描いた絵。幼児は日記のモチーフを一生懸命描こうとしているが、手先がまだ不器用で、線は震えて形も大きく崩れている。何を描いたのか一目では分かりにくいくらい、いびつで構わない。線の太さや塗り方もむらだらけで、クレヨンは輪郭をはみ出し、白い塗り残しとざらざらした質感がある。モチーフが紙の中で偏ったり、大きさのバランスがちぐはぐでもよい。背景に意味のない落書きはせず、モチーフだけに集中すること。文字を書く場合は、幼児が書いたような下手な字だけにすること。犬と人間は描かないこと。整った輪郭線、きれいな塗り、対称的な形は避けること。',
    },
    shirokumadadbot: {
        accountId: '899678',
        bearId: '2',
        bearDirname: 'shirokumadadbot',
        themeMode: 'elements',
        imageModel: 'gpt-image-1-mini',
        diaryPostfix: '\n\n...ってかんじの日でしたなワン',
        imagePromptPrefix: [
            '絵日記用に、下記のモチーフから印象的な要素をいくつか選び、それらを融合した「ひとつの場面」を描いてください。',
            '絵が下手な素人が趣味で描いた油絵の雰囲気にすること。パースや比率が少し狂い、筆跡は粗く、色も少し濁っている。上手すぎる絵や整った静物画にしないこと。',
            'コマ割りや複数の絵に分けず、ひとつの視点から見たひとつの空間として描き、すべての要素が同じ遠近感で同居していること。空間が不自然になってもよく、ごちゃっとしたカオスな雰囲気にして構いません(全ての要素を盛り込む必要はありません)。',
            '絵の中に文字を入れる場合は、看板や貼り紙などに短い単語を1〜2個までにし、日記の文章をそのまま書き写さないこと。説明文やキャプションのような文字は入れないでください。',
            '日記の著者の姿と犬は絶対に描かないこと。絵や画面の中に描かれたものを含め、人間の顔は描かないこと。商品やパッケージは実在のブランドではなく架空のデザインにすること。',
            '絵の具を厚く盛り、筆とパレットナイフの跡がはっきり残ること。キャンバスの布目も見えること。細部は描き込まず、筆跡の大きな塊で表すこと。色は、絵の具を混ぜすぎて少し濁った、落ち着いた色合いにすること。',
            '筆のストロークの長さや向きはバラバラで、長い一筆も短いちょん付けも混ざり、均一なタッチの繰り返しにしないこと。下地や塗り残しが所々に見え、途中で諦めたような粗い部分もあり、完成度は低くてよい。一部だけ丁寧に描き込み、他は雑に済ませたような、密度のムラがあること。',
            '描き手は、休日にだけ描く日曜画家で、構図を決める前に描き始めてしまい、画面の端の方は雑に塗って終わらせた。',
        ].join(''),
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
        // --- Step 1: 日記から「絵にする題材（テーマ）」を抽出する ---
        // config.themeMode が指定されたボットのみ実施。それ以外のボットはこのステップをスキップして日記をそのまま渡す。
        imageSubject = stripWan(markovText); // フォールバック：抽出失敗時は日記テキストをそのまま使う
        if (config.themeMode) {
            // 題材の抽出に失敗(モデル名の誤りなど)しても、画像生成そのものは続けたいので、ここだけ別にcatchする
            try {
                const themePrompt = THEME_PROMPTS[config.themeMode];
                const themeResponse = await client.chat.completions.create({
                    'model': pickModel('Theme', process.env.THEME_MODEL || DEFAULT_THEME_MODEL),
                    'max_completion_tokens' : 1024,
                    'messages': [
                        { role: 'system', content: themePrompt.system },
                        { role: 'user', content: themePrompt.user(stripWan(markovText)) },
                    ],
                });
                const extracted = themeResponse.choices?.[0]?.message?.content?.trim();
                if (extracted) {
                    imageSubject = extracted;
                    console.log(`Image subject extracted: "${imageSubject}"`);
                }
            } catch (error) {
                console.error(`Theme extraction failed for ${config.bearDirname}, using the diary text as is:`, error.message);
            }
        }

        // --- Step 2: 抽出したテーマで画像生成 ---
        // imagePromptPrefix（絵柄の指定）＋ 抽出したテーマ（主役）を組み合わせてプロンプトを構成
        imageCompletion = await client.images.generate({
            'model': pickModel('Image', process.env.IMAGE_MODEL || config.imageModel || 'gpt-image-1-mini'),
            'prompt': `${config.imagePromptPrefix}\n描くモチーフ: ${imageSubject}`,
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
        <!-- image-subject: ${imageSubject.replace(/--/g, '- -')} -->
        <div class="diary-image">
            <img width="360px" src="${imageFilename}" alt="${escapeHtml(imageSubject)}">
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
