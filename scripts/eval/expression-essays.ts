/**
 * 進階表達法真模型評估用的虛構作文（15 篇）
 *
 * 全部虛構：沒有真實學生、沒有真實作文。刻意涵蓋：
 *   • 程度：弱（A2）、中（B1）、強（B2）
 *   • 題型：議論、經驗敘述、看圖／書信、描述
 *   • 台灣學生常見錯誤：主謂一致、時態、中式搭配、連接詞誤用、run-on
 *   • 邊界：極短作文（2 句）、幾乎沒錯的強作文、含數字與專有名詞的作文
 */
import type { ExpressionEssayInput } from "../../api/_lib/expressionPrompts";

export interface EvalEssay extends ExpressionEssayInput {
  id: string;
  band: "WEAK" | "MID" | "STRONG" | "EDGE";
}

export const EVAL_ESSAYS: EvalEssay[] = [
  {
    id: "w01", band: "WEAK", title: "My Favorite Holiday", topic: "描述你最喜歡的節日，並說明原因。", levelHint: "A2",
    content: `My favorite holiday is Chinese New Year. Because I can get red envelopes and eat many delicious food. In Chinese New Year, my family will go back to my grandmother house. We eat dinner together and talk many things. My grandmother always cook fish and dumplings, it is very delicious.

I like Chinese New Year also because I don't need to go to school. I can play video games all day and sleep late. But I think the most important thing is I can see my cousins. We play cards and set off firecrackers. It is very happy. I hope every day is Chinese New Year.`,
    knownErrorQuotes: ["eat many delicious food", "my grandmother house", "talk many things", "My grandmother always cook fish"],
  },
  {
    id: "w02", band: "WEAK", title: "Should Students Wear School Uniforms?", topic: "學生是否應該穿制服？請表達你的看法。", levelHint: "A2",
    content: `I think students should not wear school uniforms. First, school uniforms are very ugly and not comfortable. In summer, it is very hot and we sweat a lot. Second, students can not show their personality if everyone wear the same clothes.

Some people say uniforms can make students more equal. But I think it is not true, because rich students still have expensive shoes and bags. In my opinion, school should let students choose what they want to wear. So that students will feel more happy and study more hard.`,
    knownErrorQuotes: ["if everyone wear the same clothes", "more happy", "study more hard"],
  },
  {
    id: "w03", band: "WEAK", title: "A Person I Admire", topic: "描述一位你敬佩的人。", levelHint: "A2",
    content: `The person I admire is my father. He is a taxi driver. He work very hard every day, from morning to night. Even he is tired, he never complain. When I was child, I don't understand why he always come home so late.

Now I know he work hard for our family. He want me to have a good future. He always say to me "study hard, then you will not be tired like me". I am very touch. I will study hard and make him proud.`,
    knownErrorQuotes: ["He work very hard", "Even he is tired", "I am very touch"],
  },
  {
    id: "w04", band: "WEAK", title: "Online Shopping", topic: "網路購物的優缺點。", levelHint: "A2",
    content: `Nowadays, many people like to buy things on the internet. Online shopping is very convenient, you can buy things at home and you don't need go out. Also, the price is usually more cheap than the store.

However, online shopping has some problems. Sometimes the thing you buy is different with the picture. And you can not touch it before you buy. My mother once bought a dress online, but it was too small and she can't return it. So I think we should be careful when we shopping online.`,
    knownErrorQuotes: ["you don't need go out", "more cheap", "different with the picture", "when we shopping online"],
  },
  {
    id: "m01", band: "MID", title: "The Importance of Reading", topic: "閱讀的重要性。", levelHint: "B1",
    content: `Reading is one of the most important habits a person can have. Through reading, we can learn knowledge that we cannot get from our daily life. For example, by reading history books, we can know what happened hundreds of years ago. Reading novels also lets us experience different lives and understand how other people think.

However, many teenagers today prefer watching short videos to reading books. They think books are boring and take too much time. In my view, this is a pity. Short videos can only give us information in pieces, but books help us think deeply. If we want to become a person with wisdom, we should spend at least thirty minutes reading every day.`,
    knownErrorQuotes: ["learn knowledge", "become a person with wisdom"],
  },
  {
    id: "m02", band: "MID", title: "An Unforgettable Trip", topic: "一次難忘的旅行。", levelHint: "B1",
    content: `Last summer, my family and I went to Hualien for three days. It was the most unforgettable trip in my life. On the first day, we visited Taroko Gorge. The mountains were so high and the river was so clear that I couldn't believe my eyes. We walked along the trail for two hours, and although I was tired, I felt very relaxed.

On the second day, something unexpected happened. When we were driving to the beach, our car broke down in the middle of the road. My father was very worried, but a local man stopped and helped us call a repair shop. He even gave us some fruit while we were waiting. This experience taught me that kindness from strangers can turn a bad day into a good memory.`,
    knownErrorQuotes: ["the most unforgettable trip in my life"],
  },
  {
    id: "m03", band: "MID", title: "Part-time Jobs for High School Students", topic: "高中生是否應該打工？", levelHint: "B1",
    content: `More and more high school students in Taiwan have part-time jobs. Some people think it is a waste of time, but I believe working part-time can bring many benefits to students.

First of all, students can learn how to manage money. When they earn money by themselves, they will understand that money is not easy to get, so they will not spend it carelessly. Second, a part-time job can improve students' communication skills. For instance, working in a convenience store requires talking to many different customers every day.

Of course, students should not work too many hours, or their grades may go down. As long as they can balance work and study, a part-time job is a valuable experience.`,
    knownErrorQuotes: [],
  },
  {
    id: "m04", band: "MID", title: "A Letter to My Future Self", topic: "寫一封信給十年後的自己。", levelHint: "B1",
    content: `Dear Future Me,

When you read this letter, you are probably twenty-seven years old. I wonder if you have become an engineer like I dream now. Right now I am preparing for the GSAT, and every day is full of tests and homework. Sometimes I feel stressed and want to give up, but I keep telling myself that all the hard work will be worth it.

I hope you still remember the promises we made. Please keep exercising, because you always say you are too busy. Please call Mom and Dad more often, because they are getting older. Most importantly, I hope you are doing something you really love, not just something that makes money.

Best wishes,
Your 17-year-old self`,
    knownErrorQuotes: ["like I dream now"],
  },
  {
    id: "m05", band: "MID", title: "Pets in Apartments", topic: "住在公寓是否適合養寵物？", levelHint: "B1",
    content: `Many people living in apartments want to keep pets, especially dogs and cats. In my opinion, it is fine to have a pet in an apartment, but owners must take responsibility.

The biggest problem is noise. If a dog barks all day, the neighbors will be angry. Also, some people are afraid of animals or allergic to them, so pet owners should keep their pets away from public areas like elevators. On the other hand, pets can bring happiness to people who live alone. They can reduce loneliness and make people feel loved.

Therefore, I think the key point is not whether people live in an apartment, but whether they are responsible owners.`,
    knownErrorQuotes: [],
  },
  {
    id: "s01", band: "STRONG", title: "Artificial Intelligence in the Classroom", topic: "AI 是否應該被用於學校教育？", levelHint: "B2",
    content: `Artificial intelligence has quietly entered our classrooms. From translation apps to chatbots that can explain math problems, students today have access to tools that previous generations could only imagine. While some teachers worry that AI will make students lazy, I believe that, when used properly, it can be a powerful learning partner.

The greatest advantage of AI is that it offers personalized help. In a class of forty students, a teacher cannot answer every question, but an AI tutor is available at any time and never loses patience. Nevertheless, there is a real danger that students will simply copy answers without thinking. To prevent this, schools should teach students how to ask good questions rather than ban the technology altogether. After all, the goal of education is not to avoid new tools, but to learn how to use them wisely.`,
    knownErrorQuotes: [],
  },
  {
    id: "s02", band: "STRONG", title: "The Pressure of Exams", topic: "考試壓力對學生的影響。", levelHint: "B2",
    content: `In Taiwan, exams shape almost every aspect of a high school student's life. We are tested weekly, ranked monthly, and judged, in the end, by a single set of scores. Although exams are meant to measure learning, the pressure they create often does the opposite.

When I was preparing for a major test last year, I studied until two in the morning for weeks. My scores improved, but I lost my appetite, stopped seeing friends, and could hardly remember anything I had memorized once the test was over. This experience made me realize that stress does not always lead to better learning.

I am not suggesting that exams should be abolished. Instead, schools could reduce the number of high-stakes tests and include more projects and presentations. Such changes would allow students to show what they can do, not just what they can remember.`,
    knownErrorQuotes: [],
  },
  {
    id: "s03", band: "STRONG", title: "Fast Fashion", topic: "快時尚對環境的影響。", levelHint: "B2",
    content: `Cheap and trendy clothes are now available everywhere, and many teenagers buy new outfits every month. This phenomenon, known as fast fashion, may seem harmless, but it comes at a heavy cost to the environment.

Producing a single cotton T-shirt requires a huge amount of water, and most fast-fashion items are worn only a few times before being thrown away. As a result, landfills are filling up with clothes that could have been reused. What is worse, the cheap synthetic fabrics release tiny plastic fibers into the ocean every time they are washed.

As consumers, we have more power than we think. Buying fewer but better clothes, shopping at second-hand stores, and swapping clothes with friends are simple steps that can make a difference.`,
    knownErrorQuotes: [],
  },
  {
    id: "e01", band: "EDGE", title: "My Dream", topic: "我的夢想。", levelHint: "A2",
    content: `My dream is become a doctor. Because I want to help many sick people.`,
    knownErrorQuotes: ["My dream is become a doctor"],
  },
  {
    id: "e02", band: "EDGE", title: "Using Public Transportation", topic: "鼓勵大眾使用大眾運輸的方法。", levelHint: "B1",
    content: `In Taipei, about 2 million people take the MRT every day. However, many people in other cities still prefer to ride scooters or drive cars. I think the government should do more to encourage people to use public transportation.

First, the government can lower ticket prices. For example, the TPASS monthly pass costs NT$1,200 and allows unlimited rides, which has already attracted many commuters. Second, more bus routes should be added in small towns, because buses there only come once an hour. If public transportation becomes cheaper and more convenient, people will naturally leave their cars at home.`,
    knownErrorQuotes: [],
  },
  {
    id: "e03", band: "EDGE", title: "A Rainy Day", topic: "看圖寫作：一個下雨天。", levelHint: "A2",
    content: `One day, Amy was walking to school. Suddenly, it start to rain very heavy. She forgot to bring her umbrella, so she run to a store to hide the rain. In the store, she met a old man. The old man saw she was wet, so he give her a umbrella. Amy said thank you and went to school. Next day, she brought the umbrella back to the store, but the old man was not there. The store owner told her the old man come every rainy day to give umbrellas to students. Amy was very moved.`,
    knownErrorQuotes: ["it start to rain very heavy", "she run to a store", "hide the rain", "a old man", "he give her a umbrella"],
  },
];
