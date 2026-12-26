/**
 * 進階表達法正式驗證用的「保留組」虛構作文（15 篇，2026-12-26 新寫）
 *
 * 用途：驗證器是用第一組 15 篇（expression-essays.ts）的輸出調整的；
 * 這一組題目與內容都不同，用來確認新驗證器不是只貼合第一組。
 *
 * 全部虛構：沒有真實學生、沒有真實作文。配置與第一組相同：
 *   弱 4、中 5、強 3、邊界 3（極短作文、含數字與專有名詞、看圖敘事）
 * knownErrorQuotes 必須逐字出現在作文中。
 */
import type { EvalEssay } from "./expression-essays";

export const HOLDOUT_ESSAYS: EvalEssay[] = [
  {
    id: "hw01", band: "WEAK", title: "My Best Friend", topic: "介紹你最好的朋友。", levelHint: "A2",
    content: `My best friend is Kevin. We know each other since elementary school. He is very tall and he like to play basketball. Every day after school, we go to the park and play basketball together.

Kevin is very kind. When I was sick last year, he bring my homework to my house and teach me math. I was very touch. Sometimes we fight, but we always say sorry very fast. I think a good friend is very important in our life. I hope we can be friends forever.`,
    knownErrorQuotes: ["We know each other since elementary school", "he like to play basketball", "he bring my homework", "I was very touch"],
  },
  {
    id: "hw02", band: "WEAK", title: "Should Junior High Students Have Homework on Weekends?", topic: "週末是否應該有回家作業？", levelHint: "A2",
    content: `I think students should not have homework on weekends. We study very hard from Monday to Friday, so we are very tired. Weekend is the time to relax. If we have too many homework, we can not rest and we will feel stress.

Some teachers say homework can help students remember the lessons. It is true, but students also need time to do sports and stay with family. I think teachers can give a little homework, not a lot. In this way, students can study and have fun at the same time.`,
    knownErrorQuotes: ["too many homework", "we will feel stress", "Weekend is the time to relax"],
  },
  {
    id: "hw03", band: "WEAK", title: "My Hometown", topic: "介紹你的家鄉。", levelHint: "A2",
    content: `My hometown is a small town in Pingtung. There are many farms and the air is very fresh. People there are very friendly. When you walk on the street, everyone will say hello to you.

The most famous food in my hometown is wax apples. They are very sweet and juicy. Many tourists come to buy them in spring. But there are not many jobs, so many young people move to big cities. I hope my hometown can become more popular and young people can come back.`,
    knownErrorQuotes: ["When you walk on the street, everyone will say hello to you"],
  },
  {
    id: "hw04", band: "WEAK", title: "Playing Mobile Games", topic: "玩手機遊戲的好處與壞處。", levelHint: "A2",
    content: `Nowadays, many students like to play mobile games. Playing games have some good points. It can help us relax after studying, and we can make friends with other players.

But playing too much games is bad for us. Some students play games until midnight, so they are very sleepy in class. Their eyes also become bad. And some games cost a lot of money. I think we can play games, but we must control the time. For example, one hour a day is enough.`,
    knownErrorQuotes: ["Playing games have some good points", "playing too much games", "Their eyes also become bad"],
  },
  {
    id: "hm01", band: "MID", title: "The Value of Learning a Second Language", topic: "學習第二外語的價值。", levelHint: "B1",
    content: `Learning a second language is more and more important in today's world. First, it gives us more chances to find a good job. Many companies want employees who can speak English or Japanese, because they need to do business with foreign customers.

Second, learning a language helps us understand other cultures. When I learned Japanese, I not only learned words but also learned how Japanese people think and behave. This made me more open-minded. Of course, learning a language is not easy. It takes a lot of time and patience. However, I believe the effort is worth it, because a new language opens a new window to the world.`,
    knownErrorQuotes: ["more and more important"],
  },
  {
    id: "hm02", band: "MID", title: "A Time I Failed", topic: "一次失敗的經驗以及你學到什麼。", levelHint: "B1",
    content: `Last year, I joined the school speech contest. I practiced for two weeks and I thought I was ready. However, when I stood on the stage and saw so many people, my mind went blank. I forgot what I wanted to say and I stood there for almost one minute. In the end, I did not get any prize.

At first, I felt very embarrassed and I did not want to talk to anyone. But my teacher told me that failure is a part of learning. She suggested me to practice in front of my family and classmates. This year, I joined the contest again and I won the third prize. This experience taught me that failure is not the end, it is a chance to grow.`,
    knownErrorQuotes: ["She suggested me to practice", "failure is not the end, it is a chance to grow"],
  },
  {
    id: "hm03", band: "MID", title: "Should Schools Ban Sugary Drinks?", topic: "學校是否應該禁止販賣含糖飲料？", levelHint: "B1",
    content: `Recently, some people suggest that schools should stop selling sugary drinks. I agree with this idea. Drinking too much sugar can cause many health problems, such as obesity and bad teeth. Since students spend most of their time at school, schools have the responsibility to provide healthy choices.

However, some students argue that they have the right to choose what they drink. They also say that even if schools ban these drinks, students can still buy them outside. This is true, but banning sugary drinks at school can at least reduce how much sugar students drink every day. In addition, schools can provide more water fountains and sell unsweetened tea. In my opinion, a healthy environment will help students build good habits.`,
    knownErrorQuotes: ["some people suggest that schools should stop"],
  },
  {
    id: "hm04", band: "MID", title: "My Grandfather's Garden", topic: "描述一個對你有意義的地方。", levelHint: "B1",
    content: `When I was a child, I spent every summer vacation at my grandfather's house in the countryside. Behind his house, there was a small garden. He grew tomatoes, cucumbers and many kinds of flowers. Every morning, I helped him water the plants and pick the vegetables.

My grandfather always said that plants are like people. If you take care of them patiently, they will grow strong. I did not understand this when I was young. Now I am a high school student and I feel a lot of pressure. Whenever I feel tired, I think about the garden and my grandfather's words. They remind me to be patient with myself.`,
    knownErrorQuotes: [],
  },
  {
    id: "hm05", band: "MID", title: "Volunteering", topic: "高中生是否應該參與志工服務？", levelHint: "B1",
    content: `I think high school students should do volunteer work. Last winter, I volunteered at a library in my neighborhood. I helped to put books back on the shelves and read stories to children. At first I thought it was boring, but soon I found it very meaningful.

Volunteering can teach students many things that they cannot learn in the classroom. For example, we can learn how to communicate with different people and how to work as a team. Also, helping others makes us feel happy and useful. Some people worry that volunteering will take away time for studying. But if students plan their time well, they can do both. So I encourage every student to try volunteer work at least once.`,
    knownErrorQuotes: ["I helped to put books back"],
  },
  {
    id: "hs01", band: "STRONG", title: "Social Media and Self-Esteem", topic: "社群媒體對青少年自信心的影響。", levelHint: "B2",
    content: `Social media has become an inseparable part of teenagers' lives. While it allows young people to stay connected with friends and express themselves, it can also do serious harm to their self-esteem. On platforms like Instagram, users tend to post only the best moments of their lives, carefully edited and filtered. As a result, teenagers who scroll through these images every day may start to compare themselves with others and feel that their own lives are not good enough.

Moreover, the number of likes and comments has turned into a measure of popularity. Some students feel anxious when their posts do not receive enough attention, and they may even delete them. To deal with this problem, schools should teach media literacy, helping students understand that what they see online is not the whole picture. Teenagers themselves should also learn to limit their screen time and focus on real relationships.`,
    knownErrorQuotes: [],
  },
  {
    id: "hs02", band: "STRONG", title: "Should Cities Build More Bike Lanes?", topic: "城市是否應該增設自行車道？", levelHint: "B2",
    content: `As traffic jams and air pollution become more serious in many cities, building more bike lanes seems to be a reasonable solution. Cycling produces no emissions, takes up little space, and is good for people's health. If cities provide safe and connected bike lanes, more people will be willing to leave their cars at home.

However, building bike lanes is not as simple as painting lines on the road. In many crowded cities, roads are already narrow, and taking away space from cars may make traffic even worse in the short term. Besides, if bike lanes are not separated from car lanes, cyclists will still feel unsafe. Therefore, I believe cities should build bike lanes step by step, starting from areas near schools and MRT stations, and combine them with public bike-sharing systems. Only when cycling becomes safe and convenient will people truly change their habits.`,
    knownErrorQuotes: [],
  },
  {
    id: "hs03", band: "STRONG", title: "The Meaning of Success", topic: "你如何定義成功？", levelHint: "B2",
    content: `Many people define success as having a high income or a famous title. In Taiwan, students are often told that getting into a top university is the first step toward a successful life. Although these achievements are certainly valuable, I believe that success should be measured by more than money and status.

To me, success means being able to do what I love while making a positive difference to the people around me. A teacher who inspires her students, or a nurse who comforts patients at night, may never become rich, but they are successful in a deeper sense. Furthermore, success is not a single destination but a continuous process. Every time we overcome a difficulty or learn something new, we move one step closer to the person we want to become. If we only chase other people's definition of success, we may achieve a lot but still feel empty.`,
    knownErrorQuotes: [],
  },
  {
    id: "he01", band: "EDGE", title: "My Weekend", topic: "我的週末。", levelHint: "A2",
    content: `Last weekend I go to the beach with my family. The weather is very good and we are very happy.`,
    knownErrorQuotes: ["Last weekend I go to the beach", "The weather is very good"],
  },
  {
    id: "he02", band: "EDGE", title: "Reducing Food Waste", topic: "如何減少食物浪費。", levelHint: "B1",
    content: `According to the Environmental Protection Administration, Taiwan throws away about 3,000 tons of food every day. Much of this food is still safe to eat. I think both families and stores can do more to reduce food waste.

At home, families can plan their meals and buy only what they need. Leftovers can be used to make new dishes, such as fried rice. In stores, convenience stores like 7-Eleven already sell food that is close to its expiration date at a 35% discount. If more stores follow this example, less food will end up in the trash.`,
    knownErrorQuotes: [],
  },
  {
    id: "he03", band: "EDGE", title: "A Lost Wallet", topic: "看圖寫作：撿到錢包。", levelHint: "A2",
    content: `One afternoon, Tom was riding his bike home. He saw a wallet on the ground. He stop and pick it up. There was a lot of money and a ID card in it. Tom wanted to keep the money, but he think it is not right. So he take the wallet to the police station. Two days later, a woman came to his school. She was the owner of the wallet. She thank Tom and gave him a box of cookies. Tom felt very proud of himself.`,
    knownErrorQuotes: ["He stop and pick it up", "a ID card", "he think it is not right", "he take the wallet", "She thank Tom"],
  },
];
