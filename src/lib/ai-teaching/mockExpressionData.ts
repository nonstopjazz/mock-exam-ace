/**
 * Writing Expression Upgrade —— 虛構測試資料（M1：expr-v2）
 *
 * 🛑 全部虛構：學生、作文、AI 輸出都是為了原型與測試寫的，與任何真實學生無關。
 *    MOCK_EXPRESSION_OUTPUT 是【人工撰寫】、模擬 DeepSeek 應該產出的樣子，
 *    不是真的呼叫 DeepSeek 得到的（M0 不呼叫付費 API）。
 *
 * 它同時是驗證器的「合格範例」：scripts/verify-expression-upgrade.ts 會確認
 * 它通過 validateExpressionUpgrade，並以它為基礎做各種破壞測試。
 */

import type { ExpressionUpgradeOutput } from "./expressionContract";

export interface MockEssay {
  essay_id: string;
  text_id: string;
  student_id: string;
  student_name: string;
  title: string;
  topic: string;
  content: string;
  submitted_at: string;
}

/** 第一篇：產生進階表達的來源作文（刻意保留學生常見的錯誤與平淡表達） */
export const MOCK_ESSAY: MockEssay = {
  essay_id: "00000000-0000-4000-8000-0000000e5501",
  text_id: "00000000-0000-4000-8000-0000000e7701",
  student_id: "00000000-0000-4000-8000-00000057d001",
  student_name: "林小安（虛構）",
  title: "Should Students Be Allowed to Use Smartphones at School?",
  topic: "請寫一篇英文作文，第一段說明你是否贊成學生在校使用手機及理由，第二段說明可能的問題與你的建議。",
  content: [
    "Nowadays, many students have smartphones. Some people think students should not use phones at school, but I think phones are very useful for students. First, we can use phones to search information when we have questions in class. It is very convenient and we can learn more things. Second, phones can help students contact with their parents. If something happen, parents can know it immediately.",
    "However, phones also have some bad effects. Some students play games in class and they don't listen to the teacher. In my opinion, schools should make some rules. For example, students can only use phones in break time. In conclusion, if we use phones in a right way, phones can be a good tool for our study.",
  ].join("\n\n"),
  submitted_at: "2026-12-20T09:12:00+08:00",
};

/**
 * 第二篇：同一位學生之後交的新作文，用來示範 Task D 的「自主運用」判斷。
 * 刻意包含：正確自主使用、使用但不正確、只是相似字面但不是同一個表達。
 */
export const MOCK_FOLLOWUP_ESSAY: MockEssay = {
  essay_id: "00000000-0000-4000-8000-0000000e5502",
  text_id: "00000000-0000-4000-8000-0000000e7702",
  student_id: MOCK_ESSAY.student_id,
  student_name: MOCK_ESSAY.student_name,
  title: "The Value of Club Activities",
  topic: "請說明社團活動對高中生的影響，並舉出你的經驗。",
  content: [
    "Club activities can be a valuable tool for students to grow. Not only they help us make friends, but they also teach us teamwork. When I joined the guitar club, I was so nervous that I could not play a single note at first.",
    "Club activities can also be a double-edged sword. Some students spend so much time on clubs instead of study for exams. Used wisely, club time can make our school life more balanced.",
  ].join("\n\n"),
  submitted_at: "2027-01-10T19:40:00+08:00",
};

export const MOCK_EXPRESSION_OUTPUT: ExpressionUpgradeOutput = {
  schema_version: "expr-v2",
  items: [
    {
      item_ref: "E1",
      source_quote: "Nowadays, many students have smartphones.",
      why_selected_zh: "開頭句是閱卷老師的第一印象。這句正確但很平淡，而且和題目的爭議沒有連結，值得示範如何讓開頭直接帶出主題。",
      variants: [
        {
          variant_ref: "E1-V1",
          rewrite_en: "Nowadays, smartphones have become a part of many students' daily lives.",
          translation_zh: "如今，智慧型手機已經成為許多學生日常生活的一部分。",
          teaching_point_zh: "把主詞從 students 換成 smartphones，用 have become a part of 表達「已經融入」，比單純的 have 更有畫面。",
          upgrade_type: "STRUCTURAL",
          level: "B1",
          usage_context_zh: "議論文開頭描述現象，適用於各種科技、生活類題目。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E1-V2",
          rewrite_en: "These days, it is hard to find a student without a smartphone.",
          translation_zh: "這年頭，很難找到一個沒有智慧型手機的學生。",
          teaching_point_zh: "用「很難找到沒有……的人」的反面說法強調普及，比 many students have 更生動。",
          upgrade_type: "RHETORICAL",
          level: "B2",
          usage_context_zh: "想強調某件事非常普遍時使用。",
          preserves_meaning: false,
          extends_idea: false,
          meaning_change_note_zh: "語氣比原句強（幾乎人人都有），使用前要確認這樣說符合事實，不要為了生動而誇大。",
        },
        {
          variant_ref: "E1-V3",
          rewrite_en: "Nowadays, smartphones are everywhere on campus, which has sparked a debate over whether students should use them at school.",
          translation_zh: "如今校園裡到處都是智慧型手機，這引發了學生是否該在校使用手機的爭論。",
          teaching_point_zh: "用 which 把現象和爭議接在一起，開頭第一句就點出題目要討論的問題，下一句表明立場就很順。",
          upgrade_type: "COHERENCE",
          level: "B2",
          usage_context_zh: "議論文開頭，從現象自然帶到正反爭議。",
          preserves_meaning: false,
          extends_idea: false,
          meaning_change_note_zh: "把原本第二句的爭議提前帶進開頭句，內容仍出自原文，沒有新增事實。",
        },
      ],
    },
    {
      item_ref: "E2",
      source_quote: "phones are very useful for students",
      why_selected_zh: "這是全文的主張句，但 very useful 很籠統，讀者不知道「有用在哪裡」。主張句寫得具體，後面的理由才有方向。",
      variants: [
        {
          variant_ref: "E2-V1",
          rewrite_en: "phones can be a valuable tool for students",
          translation_zh: "手機可以是學生很有價值的工具",
          teaching_point_zh: "very useful 是形容詞的堆疊；改用名詞片語 a valuable tool for，主張更明確，也是寫作常用搭配。",
          upgrade_type: "COLLOCATION",
          level: "B1",
          usage_context_zh: "表達某樣東西對某群人有幫助，例如科技、網路、社團。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E2-V2",
          rewrite_en: "phones are highly beneficial to students",
          translation_zh: "手機對學生非常有益",
          teaching_point_zh: "highly 修飾形容詞比 very 正式；beneficial 後面接 to，表示「對誰有益」。",
          upgrade_type: "LEXICAL",
          level: "B1",
          usage_context_zh: "較正式的議論文語氣。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E2-V3",
          rewrite_en: "students can benefit greatly from having phones at school",
          translation_zh: "學生可以從在校擁有手機中獲益良多",
          teaching_point_zh: "把主詞換成 students，用 benefit from 讓「學生」成為句子的焦點，呼應題目問的是學生。",
          upgrade_type: "STRUCTURAL",
          level: "B2",
          usage_context_zh: "想把重點放在「受益的人」身上時。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E2-V4",
          rewrite_en: "phones, when used properly, can make students' school life both more efficient and safer",
          translation_zh: "手機只要使用得當，可以讓學生的校園生活更有效率，也更安全",
          teaching_point_zh: "主張句先預告後面兩個理由（效率與安全），讀者一開始就知道文章的架構；when used properly 也為第二段的規範埋下伏筆。",
          upgrade_type: "IDEA_DEVELOPMENT",
          level: "B2",
          usage_context_zh: "主張句同時預告兩個論點，適合兩段式議論文。",
          preserves_meaning: false,
          extends_idea: true,
          meaning_change_note_zh: "把原文後面「查資料」與「聯絡家長」兩個理由濃縮成「效率」與「安全」提前預告，並加上「使用得當」的條件；沒有新增事實。",
        },
      ],
    },
    {
      item_ref: "E3",
      source_quote: "we can use phones to search information when we have questions in class",
      why_selected_zh: "search information 少了 for，是學生常見的搭配錯誤；這句也可以示範如何讓例子更緊扣主張。",
      variants: [
        {
          variant_ref: "E3-V1",
          rewrite_en: "we can use phones to look up information whenever questions come up in class",
          translation_zh: "課堂上一有問題，我們就可以用手機查資料",
          teaching_point_zh: "look up information 是「查資料」的自然搭配（search 後面要加 for）；questions come up 表示「問題冒出來」。",
          upgrade_type: "COLLOCATION",
          level: "B1",
          usage_context_zh: "描述查詢資料、解決問題的情境。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E3-V2",
          rewrite_en: "phones let us look up answers to our questions during class",
          translation_zh: "手機讓我們在上課時就能查到問題的答案",
          teaching_point_zh: "用 let us + 原形動詞，把原句的 we can use phones to 縮短，句子更俐落。",
          upgrade_type: "CONCISION",
          level: "B1",
          usage_context_zh: "想用較短的句子說明工具的功能時。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E3-V3",
          rewrite_en: "For instance, when a question arises in class, we can find the answer on our phones right away.",
          translation_zh: "舉例來說，課堂上出現問題時，我們可以馬上用手機找到答案。",
          teaching_point_zh: "加上 For instance，讓讀者清楚這是在支持「手機有用」的例子；a question arises 是比較正式的說法。",
          upgrade_type: "COHERENCE",
          level: "B2",
          usage_context_zh: "在主張之後接具體例子。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
      ],
    },
    {
      item_ref: "E4",
      source_quote: "It is very convenient and we can learn more things.",
      why_selected_zh: "more things 很空泛，閱卷老師讀不出「學到什麼」。這句適合示範如何把籠統的好處說具體。",
      variants: [
        {
          variant_ref: "E4-V1",
          rewrite_en: "It is very convenient, and we can learn much more.",
          translation_zh: "這非常方便，而且我們可以學到更多。",
          teaching_point_zh: "things 是最空泛的名詞之一；much more 直接當受詞就夠了。兩個獨立子句用 and 連接時，and 前面加逗號。",
          upgrade_type: "LEXICAL",
          level: "A2",
          usage_context_zh: "任何需要避免 things、stuff 這類空泛名詞的地方。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E4-V2",
          rewrite_en: "Not only is this convenient, but it also allows us to learn beyond the textbook.",
          translation_zh: "這不僅方便，也讓我們能學到課本以外的東西。",
          teaching_point_zh: "Not only 放句首時，後面要倒裝（is this）；but ... also 接第二個好處。learn beyond the textbook 把 more things 具體化。",
          upgrade_type: "STRUCTURAL",
          level: "B2",
          usage_context_zh: "一次提出兩個好處，第二個比第一個更重要時。",
          preserves_meaning: false,
          extends_idea: true,
          meaning_change_note_zh: "把「學更多東西」具體說成「學到課本以外的知識」，是對原意的合理詮釋，沒有新增事實。",
        },
        {
          variant_ref: "E4-V3",
          rewrite_en: "In this way, phones make learning easier and broaden what we can learn.",
          translation_zh: "如此一來，手機讓學習更容易，也拓展了我們能學的範圍。",
          teaching_point_zh: "In this way 承接上一句的例子，說明「所以帶來什麼好處」，句與句的關係更清楚。",
          upgrade_type: "COHERENCE",
          level: "B1",
          usage_context_zh: "舉完例子之後，總結這個例子帶來的結果。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
      ],
    },
    {
      item_ref: "E5",
      source_quote: "phones can help students contact with their parents",
      why_selected_zh: "contact 是及物動詞，後面不加 with，這是學測作文常見錯誤；同時也能示範從不同角度說明理由。",
      variants: [
        {
          variant_ref: "E5-V1",
          rewrite_en: "phones allow students to stay in touch with their parents",
          translation_zh: "手機讓學生能和父母保持聯繫",
          teaching_point_zh: "stay in touch with 是「保持聯繫」的固定搭配，with 用在這裡才正確；allow sb to V 也比 help 更貼切。",
          upgrade_type: "COLLOCATION",
          level: "B1",
          usage_context_zh: "描述與家人、朋友保持聯絡。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E5-V3",
          rewrite_en: "with phones, students can reach their parents at any time",
          translation_zh: "有了手機，學生隨時都能聯絡到父母",
          teaching_point_zh: "With + 名詞放句首表示「有了……」，reach sb 也是「聯絡到某人」的自然說法。",
          upgrade_type: "STRUCTURAL",
          level: "B1",
          usage_context_zh: "說明某樣工具帶來的能力。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E5-V4",
          rewrite_en: "phones give parents peace of mind, since they can reach their children in an emergency",
          translation_zh: "手機讓家長安心，因為緊急時他們能聯絡到孩子",
          teaching_point_zh: "換成家長的角度，用 peace of mind（安心）說明這個理由為什麼重要，論點更有說服力。",
          upgrade_type: "IDEA_DEVELOPMENT",
          level: "B2",
          usage_context_zh: "從另一個關係人的角度補強論點。",
          preserves_meaning: false,
          extends_idea: true,
          meaning_change_note_zh: "補上「家長因此安心」這一層理由；原文下一句已提到發生事情時家長能立刻知道，屬於合理延伸。",
        },
      ],
    },
    {
      item_ref: "E6",
      source_quote: "Some students play games in class and they don't listen to the teacher.",
      why_selected_zh: "and they don't 讓句子鬆散。這句是第二段唯一的具體例子，寫得生動能讓問題更有說服力。",
      variants: [
        {
          variant_ref: "E6-V1",
          rewrite_en: "Some students play games in class instead of listening to the teacher.",
          translation_zh: "有些學生在課堂上玩遊戲，而不是聽老師講課。",
          teaching_point_zh: "instead of + V-ing 把兩件事的取捨放在一起，比 and they don't 更緊湊。",
          upgrade_type: "STRUCTURAL",
          level: "B1",
          usage_context_zh: "描述「做了 A 而沒做 B」。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E6-V2",
          rewrite_en: "Some students are so absorbed in mobile games that they ignore the teacher completely.",
          translation_zh: "有些學生沉迷手遊到完全不理老師。",
          teaching_point_zh: "so ... that 表示「如此……以致於」；be absorbed in 是「專注、沉迷於」的搭配。",
          upgrade_type: "STRUCTURAL",
          level: "B2",
          usage_context_zh: "強調某種程度造成的結果。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E6-V3",
          rewrite_en: "For example, some students play games in class and ignore what the teacher is saying.",
          translation_zh: "例如，有些學生上課玩遊戲，忽略老師在說什麼。",
          teaching_point_zh: "前一句說手機有 bad effects，這句加上 For example 明確標示這是例子，段落邏輯更清楚。",
          upgrade_type: "COHERENCE",
          level: "B1",
          usage_context_zh: "說完問題之後舉例。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E6-V4",
          rewrite_en: "While the teacher is explaining the lesson, some students are busy fighting their way to the next level of a game.",
          translation_zh: "老師在講解課程的同時，有些學生正忙著在遊戲裡闖下一關。",
          teaching_point_zh: "用 While 讓「老師講課」和「學生闖關」兩個畫面同時出現，形成對比，讀者更有感。",
          upgrade_type: "RHETORICAL",
          level: "B2",
          usage_context_zh: "用對比的畫面描寫問題，讓論點更生動。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
      ],
    },
    {
      item_ref: "E7",
      source_quote: "In conclusion, if we use phones in a right way, phones can be a good tool for our study.",
      why_selected_zh: "結論句重複 phones 兩次，in a right way 也應該是 in the right way。結尾是收束全文的機會，值得升級。",
      variants: [
        {
          variant_ref: "E7-V1",
          rewrite_en: "In conclusion, if we use phones in the right way, they can be a great tool for learning.",
          translation_zh: "總之，如果我們用對方法，手機可以是很棒的學習工具。",
          teaching_point_zh: "in the right way 是固定用法（用 the）；第二個 phones 改成 they 避免重複；tool for learning 比 tool for our study 自然。",
          upgrade_type: "COLLOCATION",
          level: "B1",
          usage_context_zh: "結論句重申立場。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E7-V2",
          rewrite_en: "In conclusion, used wisely, phones can be a powerful learning tool.",
          translation_zh: "總之，只要善加使用，手機可以是強大的學習工具。",
          teaching_point_zh: "Used wisely 是分詞構句，取代 if we use phones in a right way，一個片語就表達條件。",
          upgrade_type: "STRUCTURAL",
          level: "B2",
          usage_context_zh: "表達「在某個條件下」的結論。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
        {
          variant_ref: "E7-V3",
          rewrite_en: "In conclusion, a phone is like a double-edged sword: it can help us learn, but it can also distract us.",
          translation_zh: "總之，手機就像一把雙面刃：它能幫助我們學習，也可能讓我們分心。",
          teaching_point_zh: "double-edged sword（雙面刃）同時涵蓋第一段的好處與第二段的問題，用一個比喻收束全文。",
          upgrade_type: "RHETORICAL",
          level: "B2",
          usage_context_zh: "結論同時呈現正反兩面。",
          preserves_meaning: false,
          extends_idea: true,
          meaning_change_note_zh: "比原句多了「也可能讓人分心」的提醒，內容來自第二段，屬於整合全文而非新增事實。",
        },
        {
          variant_ref: "E7-V4",
          rewrite_en: "In short, phones help us learn when we use them wisely.",
          translation_zh: "簡而言之，聰明使用手機，就能幫助我們學習。",
          teaching_point_zh: "結論不必長：用 In short 加一句話重申立場，乾淨有力。",
          upgrade_type: "CONCISION",
          level: "B1",
          usage_context_zh: "字數接近上限時的精簡結論。",
          preserves_meaning: true,
          extends_idea: false,
          meaning_change_note_zh: null,
        },
      ],
    },
  ],
  learnables: [
    {
      learnable_ref: "L1", kind: "COLLOCATION", text_en: "a valuable tool for", meaning_zh: "對……很有價值的工具",
      reusable_pattern: "N + can be a valuable tool for + 人／V-ing",
      pattern_explanation_zh: "用「名詞片語」取代 very useful 這種形容詞堆疊，直接說出它是什麼、對誰有用，主張句更明確。",
      usage_constraints: ["後面接人（for students）或 V-ing（for building …）", "valuable 可換成 powerful、practical，但不要和 very 連用"],
      transfer_examples: [
        { topic_zh: "語言學習", example_en: "A dictionary app can be a valuable tool for language learners.", translation_zh: "字典 app 對學語言的人來說是很有價值的工具。" },
        { topic_zh: "志工服務", example_en: "Volunteering can be a valuable tool for building confidence.", translation_zh: "當志工可以是建立自信很有價值的方法。" },
      ],
      source_variant_refs: ["E2-V1"],
    },
    {
      learnable_ref: "L2", kind: "PHRASE", text_en: "benefit greatly from", meaning_zh: "從……獲益良多",
      reusable_pattern: "S + benefit greatly from + N／V-ing",
      pattern_explanation_zh: "把「東西對人有好處」改成「人從東西得到好處」，主詞換成受益的人，句子更有重點。",
      usage_constraints: ["from 後面接名詞或 V-ing", "greatly 放在 benefit 後面，不放句尾"],
      transfer_examples: [
        { topic_zh: "運動與健康", example_en: "Many teenagers benefit greatly from regular exercise.", translation_zh: "許多青少年從規律運動中獲益良多。" },
        { topic_zh: "觀光與地方發展", example_en: "Small towns can benefit greatly from tourism.", translation_zh: "小鎮可以從觀光中獲益良多。" },
      ],
      source_variant_refs: ["E2-V3"],
    },
    {
      learnable_ref: "L3", kind: "COLLOCATION", text_en: "look up information", meaning_zh: "查資料",
      reusable_pattern: "look up + 資訊／字詞（+ online / in a dictionary）",
      pattern_explanation_zh: "中文的「搜尋資料」直譯成 search information 是錯的搭配；查資料要用 look up information 或 search for information。",
      usage_constraints: ["search 後面要加 for：search for information", "look up 是可分片語：look it up"],
      transfer_examples: [
        { topic_zh: "閱讀習慣", example_en: "I look up new words in an online dictionary while reading English novels.", translation_zh: "我讀英文小說時會用線上字典查生字。" },
        { topic_zh: "旅行", example_en: "Before visiting a new city, I always look up information about local customs.", translation_zh: "去一個新城市之前，我都會先查當地風俗的資料。" },
      ],
      source_variant_refs: ["E3-V1"],
    },
    {
      learnable_ref: "L4", kind: "PATTERN", text_en: "Not only ..., but ... also ...", meaning_zh: "不僅……而且……（Not only 句首要倒裝）",
      reusable_pattern: "Not only + 助動詞 + S + V ..., but S + also + V ...",
      pattern_explanation_zh: "把「它很方便，而且我們能學更多」兩件事用一個句型串起來，強調第二件事更重要。",
      usage_constraints: ["Not only 放句首時要倒裝：Not only does / is / can …", "but 後面的子句不倒裝；also 放在動詞前"],
      transfer_examples: [
        { topic_zh: "閱讀", example_en: "Not only does reading improve our vocabulary, but it also widens our view of the world.", translation_zh: "閱讀不僅能增加字彙，還能開闊我們的視野。" },
        { topic_zh: "天災", example_en: "Not only did the typhoon damage crops, but it also cut off power to many homes.", translation_zh: "颱風不僅毀了農作物，還讓許多家庭停電。" },
      ],
      source_variant_refs: ["E4-V2"],
    },
    {
      learnable_ref: "L5", kind: "EXPRESSION", text_en: "In this way,", meaning_zh: "如此一來（承接上文、帶出結果）",
      reusable_pattern: "…. In this way, S + V（結果）",
      pattern_explanation_zh: "用來把前一句的做法和後面的結果接起來，比 so 更像寫作的銜接。",
      usage_constraints: ["前一句要先說出具體的做法", "後面接逗號，再接完整的句子"],
      transfer_examples: [
        { topic_zh: "環保", example_en: "We sorted our trash every day. In this way, our class cut down on waste.", translation_zh: "我們每天做垃圾分類，如此一來，班上的垃圾量減少了。" },
        { topic_zh: "家庭", example_en: "My sister reads aloud to our grandparents every night. In this way, they feel less lonely.", translation_zh: "我姊姊每晚念書給祖父母聽，這樣一來他們比較不孤單。" },
      ],
      source_variant_refs: ["E4-V3"],
    },
    {
      learnable_ref: "L6", kind: "COLLOCATION", text_en: "stay in touch with", meaning_zh: "與……保持聯繫",
      reusable_pattern: "stay in touch with + 人",
      pattern_explanation_zh: "contact 是及物動詞，不加 with（contact with 是常見錯誤）；想說「保持聯繫」用 stay in touch with 更自然。",
      usage_constraints: ["contact 直接接受詞：contact their parents", "stay / keep in touch with 都可以"],
      transfer_examples: [
        { topic_zh: "社群媒體", example_en: "Social media helps me stay in touch with friends who moved abroad.", translation_zh: "社群媒體讓我能和搬到國外的朋友保持聯繫。" },
        { topic_zh: "畢業與師生", example_en: "Writing letters is a warm way to stay in touch with your teachers after graduation.", translation_zh: "寫信是畢業後和老師保持聯繫的溫暖方式。" },
      ],
      source_variant_refs: ["E5-V1"],
    },
    {
      learnable_ref: "L7", kind: "PHRASE", text_en: "peace of mind", meaning_zh: "安心、放心",
      reusable_pattern: "give sb peace of mind",
      pattern_explanation_zh: "把「父母可以馬上知道」改成說出感受（安心），讓理由更有說服力。",
      usage_constraints: ["peace of mind 不可數，不加 a", "常和 give / bring / offer 搭配"],
      transfer_examples: [
        { topic_zh: "旅遊", example_en: "Buying travel insurance gives my parents peace of mind.", translation_zh: "買旅遊保險讓我爸媽安心。" },
        { topic_zh: "居家安全", example_en: "Installing smoke alarms can give families peace of mind.", translation_zh: "裝設煙霧偵測器能讓家人安心。" },
      ],
      source_variant_refs: ["E5-V4"],
    },
    {
      learnable_ref: "L8", kind: "PATTERN", text_en: "... instead of V-ing ...", meaning_zh: "做了……而不是……",
      reusable_pattern: "S + V ... instead of + V-ing",
      pattern_explanation_zh: "把兩個並列的句子（玩遊戲、不聽課）合成一句，清楚表達「做了 A 而沒做 B」。",
      usage_constraints: ["instead of 後面一定接 V-ing 或名詞", "放句首時要加逗號：Instead of V-ing, S + V"],
      transfer_examples: [
        { topic_zh: "交通", example_en: "I walked to school instead of taking the bus.", translation_zh: "我走路上學，沒有搭公車。" },
        { topic_zh: "飲食", example_en: "More people now cook at home instead of eating out.", translation_zh: "現在更多人在家煮飯，而不是外食。" },
      ],
      source_variant_refs: ["E6-V1"],
    },
    {
      learnable_ref: "L9", kind: "PATTERN", text_en: "so ... that ...", meaning_zh: "如此……以致於……",
      reusable_pattern: "so + 形容詞／副詞 + that + 子句",
      pattern_explanation_zh: "說出程度和結果的關係，比 and 連接兩句更清楚。",
      usage_constraints: ["so 後面接形容詞或副詞；接名詞要用 such", "that 後面是完整的子句"],
      transfer_examples: [
        { topic_zh: "電影", example_en: "The movie was so moving that many people cried.", translation_zh: "那部電影感人到很多人都哭了。" },
        { topic_zh: "戶外活動", example_en: "The hiking trail was so steep that we had to stop and rest often.", translation_zh: "步道陡到我們得常常停下來休息。" },
      ],
      source_variant_refs: ["E6-V2"],
    },
    {
      learnable_ref: "L10", kind: "COLLOCATION", text_en: "be absorbed in", meaning_zh: "專注於、沉迷於",
      reusable_pattern: "be absorbed in + N／V-ing",
      pattern_explanation_zh: "比 play games 更能寫出「沉迷到忽略周遭」的狀態，正面（專注）負面（沉迷）都能用。",
      usage_constraints: ["in 後面接名詞或 V-ing", "可加 so … that 說出結果"],
      transfer_examples: [
        { topic_zh: "閱讀", example_en: "She was so absorbed in her novel that she missed her stop.", translation_zh: "她看小說看到入迷，坐過站了。" },
        { topic_zh: "數位生活", example_en: "Many young people are absorbed in short videos late at night.", translation_zh: "許多年輕人深夜沉迷於短影片。" },
      ],
      source_variant_refs: ["E6-V2"],
    },
    {
      learnable_ref: "L12", kind: "PATTERN", text_en: "Used wisely, ...", meaning_zh: "（分詞構句）只要善加使用，……",
      reusable_pattern: "Used + 副詞, S + can ...",
      pattern_explanation_zh: "把 if we use … in a right way 濃縮成分詞片語，結論句更精簡有力。",
      usage_constraints: ["主要子句的主詞必須是「被使用」的東西（phones），不能是 we", "副詞可換：used properly / used carefully"],
      transfer_examples: [
        { topic_zh: "休閒", example_en: "Used wisely, free time can help students discover their interests.", translation_zh: "只要善加利用，空閒時間能幫學生發現興趣。" },
        { topic_zh: "理財", example_en: "Used carefully, credit cards can make shopping more convenient.", translation_zh: "只要謹慎使用，信用卡能讓購物更方便。" },
      ],
      source_variant_refs: ["E7-V2"],
    },
    {
      learnable_ref: "L13", kind: "EXPRESSION", text_en: "a double-edged sword", meaning_zh: "雙面刃（有利也有弊）",
      reusable_pattern: "N + is like a double-edged sword",
      pattern_explanation_zh: "在結論同時承認優點和缺點，讓立場顯得周全。",
      usage_constraints: ["常用 be like / can be a double-edged sword", "後面最好補一句說明利與弊各是什麼"],
      transfer_examples: [
        { topic_zh: "網購", example_en: "Online shopping is a double-edged sword for young people.", translation_zh: "網購對年輕人來說是一把雙面刃。" },
        { topic_zh: "運動員", example_en: "Fame can be a double-edged sword for young athletes.", translation_zh: "名氣對年輕運動員來說可能是雙面刃。" },
      ],
      source_variant_refs: ["E7-V3"],
    },
  ],
  notes_for_teacher_zh: "這位學生的論點架構完整（主張、兩個理由、問題、建議），主要的提升空間在：(1) very useful、more things 這類籠統表達；(2) search information、contact with 的搭配錯誤；(3) 句與句之間缺少 For example、In this way 等銜接。建議優先練搭配詞與銜接，比追求難字更能提高分數。",
};

/**
 * Task D 原型的示範判斷（虛構）。正式版由 AI 判斷、老師確認；
 * 這裡寫死，用來展示四種運用情況在畫面上的樣子。
 */
export const MOCK_USAGE_JUDGEMENTS = [
  { learnable_ref: "L1", sentence: "Club activities can be a valuable tool for students to grow.", usage: "USED_AUTONOMOUSLY", reason_zh: "搭配正確，題目沒有要求使用，屬於自主運用。" },
  { learnable_ref: "L4", sentence: "Not only they help us make friends, but they also teach us teamwork.", usage: "USED_INCORRECTLY", reason_zh: "Not only 放句首要倒裝，應為 Not only do they help us…" },
  { learnable_ref: "L8", sentence: "Some students spend so much time on clubs instead of study for exams.", usage: "USED_INCORRECTLY", reason_zh: "instead of 後面要接動名詞：instead of studying。" },
  { learnable_ref: "L9", sentence: "When I joined the guitar club, I was so nervous that I could not play a single note at first.", usage: "USED_AUTONOMOUSLY", reason_zh: "so + 形容詞 + that 子句結構正確。" },
  { learnable_ref: "L12", sentence: "Used wisely, club time can make our school life more balanced.", usage: "USED_AUTONOMOUSLY", reason_zh: "分詞構句的邏輯主詞（club time）與 used 一致，用法正確。" },
  { learnable_ref: "L13", sentence: "Club activities can also be a double-edged sword.", usage: "USED_WITH_PROMPT", reason_zh: "（示範）假設老師在這次作業說明中提示可以使用「雙面刃」，所以只算在提示下使用。" },
].map((j) => ({
  ...j,
  essay_id: MOCK_FOLLOWUP_ESSAY.essay_id,
  essay_submitted_at: MOCK_FOLLOWUP_ESSAY.submitted_at,
  judged_by: "AI" as const,
})) as import("./expressionBank").UsageJudgement[];
