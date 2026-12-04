const fs = require('fs');
const path = require('path'); // pathモジュールを追加
const Mastodon = require('mastodon-api'); // 例としてmastodon-apiライブラリを使用
const OpenAI = require('openai');

const instanceUrl = process.env.MASTODON_INSTANCE_URL;
const accessToken = process.env.MASTODON_ACCESS_TOKEN;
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

const CONFIG = {
    shirokuma_ai_bot: {
        accountId: '110084966389366193',
        // bearId: '7',
        bearDirname: 'shirokuma_ai_bot',
        textModel: 'gpt-5.4-mini',
        imageModel: 'gpt-image-1-mini',
        // diaryPostfix: '\n\n...ってかんじの日だったワン',
        systemPrompt: 'あなたはのんびり屋のしろくまの男の子です。しばしば逆張りをします。一人称はおれです。必ず語尾にワンをつけて読み書きします。',
        // 【日本語訳】
        // 絵日記用に、下記の日記から印象的な要素を2〜3個だけ選び、それらをひとつにまとめた「ひとつの場面」を描いてください。選ばなかった要素は完全に無視すること。単一のモチーフだけの絵にはしないこと。
        // 画風は、サイバーで古めかしいローポリCG風。ネオンのような発光、ワイヤーフレームやグリッドを取り入れ、90年代のCGのような角ばったポリゴンで描くこと。
        // 構図はシンプルにして、余白を持たせること。コマ割りや複数の絵に分けないこと。
        // 街の看板など、絵の一部としての文字らしきものは構いませんが、説明文やキャプションのような文字は入れないでください。
        // 日記の著者の姿と犬は絶対に描かないこと。
        imagePromptPrefix: '絵日記用に、下記の日記から印象的な要素を2〜3個だけ選び、それらをひとつにまとめた「ひとつの場面」を描いてください。選ばなかった要素は完全に無視すること。単一のモチーフだけの絵にはしないこと。画風は、サイバーで古めかしいローポリCG風。ネオンのような発光、ワイヤーフレームやグリッドを取り入れ、90年代のCGのような角ばったポリゴンで描くこと。構図はシンプルにして、余白を持たせること。コマ割りや複数の絵に分けないこと。街の看板など、絵の一部としての文字らしきものは構いませんが、説明文やキャプションのような文字は入れないでください。日記の著者の姿と犬は絶対に描かないこと。',
    },
    goosan_bot: {
        accountId: '111713508453320063',
        // bearId: '8',
        bearDirname: 'goosan_bot',
        textModel: 'gpt-5.4',
        imageModel: 'gpt-image-2',
        // diaryPostfix: '\n\n...ってかんじの日だったワン',
        systemPrompt: 'あなたは達観したハイイログマのお兄さんです。世界の地理や景勝地などに詳しくて、落ち着いたですます調で話します。',
        imagePromptPrefix: '下記の日記から特徴的な場面を遠景の写真にしてください。遠くにさりげなく熊を一頭描いてください。',
    },
    shirokuma_neo_bot: {
        accountId: '115912783878343633', // 合ってる？
        bearDirname: 'shirokuma_neo_bot',
        // textModel: 'ft:gpt-4.1-nano-2025-04-14:personal::C0mi45ko',
        textModel: 'ft:gpt-4.1-2025-04-14:personal:260503a:DbMiQ8PY',
        imageModel: 'gpt-image-1-mini',
        systemPrompt: 'あなたはクマのキャラクターです。語尾にいつも「ワン」と付けます。ちょっぴりあまのじゃくだけど憎めない感じの性格で、どちらかと言えばのんびりしています。',
        // 【日本語訳】
        // 下記の日記から特徴的なオブジェクトを一つ選び、Blenderで初心者が初めて作ろうとしている拙いポリゴン風のグラフィックにして、メッシュも表示してください。
        // 初心者の作なので形は不揃いでいびつ、面の数は少なく角ばっていて、頂点も少しずれている。余計な演出や凝った質感・ライティングは付けないこと。
        // 背景は無地の暗いグレー(Blenderの標準のビューポートの背景色)にし、物体の周りに発光、色のにじみ、強調表示、縁取りは付けないこと。
        // 画面全体をBlenderの3Dビューポートの中身だけにしてください。メニュー、ツールバー、ヘッダー、パネルなどのBlenderのUIは描かないこと。
        // ビューポート内のグリッドやXYZ軸の線は構いません。日記の著者の姿と犬は絶対に描かないこと。
        imagePromptPrefix: '下記の日記から特徴的なオブジェクトを一つ選び、Blenderで初心者が初めて作ろうとしている拙いポリゴン風のグラフィックにして、メッシュも表示してください。初心者の作なので形は不揃いでいびつ、面の数は少なく角ばっていて、頂点も少しずれている。余計な演出や凝った質感・ライティングは付けないこと。背景は無地の暗いグレー(Blenderの標準のビューポートの背景色)にし、物体の周りに発光、色のにじみ、強調表示、縁取りは付けないこと。画面全体をBlenderの3Dビューポートの中身だけにし、メニュー、ツールバー、ヘッダー、パネル、ギズモ周りのボタンなどBlenderのUI部品は一切描かないでください(ビューポート内のグリッドやXYZ軸の線は構いません)。日記の著者の姿と犬は絶対に描かないこと。',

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

    const client = new OpenAI({ apiKey: openaiApikey });

    const textCompletion = await client.chat.completions.create({
        'model': pickModel('Text', process.env.TEXT_MODEL || config.textModel),
        'max_completion_tokens' : 1024,
        // 'temperature' : 0.9,
        'messages': [{
            'role': 'developer',
            'content': config.systemPrompt, // エンジンから取得したいところ
        }, {
            'role': 'user',
            'content': `下記は今日のあなたのSNS投稿の列挙です。印象深いいくつかの内容を上手くミックスして、口調はそのまま、400文字程度の日記の形にまとめてください。\n"""\n${contentsText}\n"""`,
        }],
    });

    if (textCompletion.choices == null || textCompletion.choices.length < 1) {
        return;
    }
    const diaryText = textCompletion.choices[0].message.content;

    let imageCompletion = null;
    try {
        imageCompletion = await client.images.generate({
            'model': pickModel('Image', process.env.IMAGE_MODEL || config.imageModel),
            'prompt': `${config.imagePromptPrefix}\n"""\n${stripWan(diaryText)}\n"""`,
            size: '1024x1024',
            quality: 'low',
        });
    } catch (error) {
        console.error(`Image generation failed for ${config.bearDirname}:`, error.message);
        // 画像生成に失敗しても日記の生成は続ける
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
        <div class="diary-text">${diaryText}</div>
`;

    if (imageCompletion && imageCompletion.data != null && imageCompletion.data.length > 0) {
        const imageFilename = `${dateString}.png`;
        const imageOutputPath = path.join(diaryOutputDir, imageFilename);
        fs.writeFileSync(imageOutputPath, imageCompletion.data[0]['b64_json'], { encoding: "base64" });
        htmlOutput += `
        <div class="diary-image">
            <img width="360px" src="${imageFilename}">
        </div>
`;
    } else {
        htmlOutput += `
        <div class="diary-image" style="color: #999; font-size: 0.8em; margin-top: 2em;">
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