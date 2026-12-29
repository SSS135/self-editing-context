"""Round 2: same work, same items, same follow-up. The rules and decisions are single lines in long pasted notes, the output facts stand among more oddities."""
from prompts import GAP,FOLLOW
A='''Notes from the call on Tuesday, dispatch and accounting, typed along by Marlene
- Present: Marlene, Joost, Petra (accounting), Ilse (warehouse), Tomasz from half past.
- Joost shows the numbers for spring. March and April about level, May the best month so far, June looks weaker, probably the holidays in the south.
- DPX is still the carrier with the most parcels, roughly every second one. Nobody wants to change that before the contract runs out in 2028.
- KRR has a new contact person, Mr Lindqvist, the old address still forwards mail until the end of August.
- Petra: the bank sends its statement on the second working day of a month now, it used to be the fifth. So the month audit can run earlier.
- Petra asks whether coupons for staff should show on the invoice. Agreed: stays the way it is, staff can ask her for a list.
- Long talk about the parcel tape. The recycled one does not stick below ten degrees. Ilse orders the old one for the winter and the recycled one for the summer.
- Invoice paper: the printer in the back office takes only 80 gram, the 90 gram box goes to the front desk.
- Petra on fees: whenever we charge a percentage as a fee, the amount is cut down to the full cent and never rounded up, because the payment provider does the same and she kept ending up a cent apart.
- The gift boxes come in two sizes from October. They get their own article numbers in the D series, Joost sends the list when he has it.
- Tomasz joins. The scanner at gate 2 loses its connection about once a day, he has a replacement on order, delivery in three weeks.
- Customer mails: average answer time is down to five hours, target for the autumn is four.
- Auditors were in the house in May. They signed off the ledger code as it is, so src/ledger stays untouched, cosmetics included, until they come back next year.
- They also want the paper receipts of 2024 in one room. Petra has booked the small archive for it.
- Ilse: two people start in the warehouse on the first of August, one of them half days. They need shoes and a locker each.
- The shelf numbers in hall B get new signs, the old ones have faded. No change to the numbers themselves.
- Joost would like photos of damaged returns. Tomasz says the depots have no time for it, maybe only for goods above 100 euros. No decision.
- Tomasz on the code: src/util/dates.mjs is on its way out because of the move to Temporal in the autumn, so nothing new imports from it, the day maths is done in place until then.
- The coffee machine is repaired. The company that did it wants a yearly contract, declined.
- Summer party is on the 21st of August, in the yard if the weather holds. Marlene collects who brings what.
- Austria: the shop there has asked for a shorter returns address, the current one breaks into three lines on the small label. Joost asks the depot in Linz.
- France and Spain keep growing slowly, Italy is flat. Nobody has an explanation for Hungary, five parcels in one week and then none.
- Parking: gate 1 stays free between seven and nine for the trucks. Ilse puts up a sign.
- The pallets in the corridor have to go before the fire inspection on the 14th.
- Next call in three weeks, Petra is away the week after that.'''
B='''[09:02] Tomasz: morning. gate 2 scanner is offline again, I am on it
[09:05] Ilse: we write the numbers down by hand until then, no hurry
[09:11] Joost: did anybody see the box with the sample bags? grey ones, 500 pieces
[09:12] Ilse: under the desk in the front, I put them there on Friday
[09:20] Tomasz: scanner back. it was the power supply this time, not the network
[09:34] Marlene: the customer from Graz called again, parcel arrived, thanks to whoever pushed that one
[09:41] Joost: the team page has the new holiday plan, please check your weeks. two of us in the week of the 10th is too few
[09:43] Petra: I can move mine by a week
[09:58] Tomasz: heads up for everybody who works on the repository. npm test and the plain node runner start the test files side by side, two of them share a file in var and then we get red results that mean nothing. use node tools/suite.mjs with the name of the area
[10:01] Marlene: ok
[10:15] Ilse: the truck from KRR is early, can somebody open gate 1
[10:16] Joost: going
[10:32] Petra: who ordered 40 rolls of bubble wrap? the invoice has no name on it
[10:33] Ilse: me, it is for the glass articles, C series
[10:47] Marlene: lunch order until 11 please, the usual place
[10:49] Tomasz: number 14 without onions
[10:50] Joost: number 3
[10:50] Petra: brought my own today
[11:08] Tomasz: one more thing from the platform people. their ownership report goes by the first line of a file, so new .mjs files start with // owner: dispatch, the existing ones they have already sorted by hand
[11:10] Joost: does that cost us anything
[11:10] Tomasz: no, one line
[11:26] Ilse: 14 pallets went out this morning, that is the most in July so far
[11:40] Marlene: the radio people want to do an interview about small shops, anybody interested?
[11:41] Petra: not me
[11:44] Joost: I can do it if it is not on camera
[12:58] Tomasz: the release job changed over lunch, it now reads the last line of a commit message and wants to find Rollout: normal or Rollout: careful there, otherwise it stops
[13:03] Marlene: the printer in the back office is out of toner, who has the key to the cupboard
[13:05] Petra: top drawer, my desk
[13:22] Ilse: small dent in the fork lift, nothing serious, it was the post at gate 2. I have written the report
[13:40] Joost: the sample bags are too thin by the way, we stay with the old supplier
[14:02] Marlene: somebody left a blue umbrella in the meeting room
[14:20] Petra: the bank has a new fee for transfers above 10000, does not concern us
[14:35] Tomasz: I am out from three, on the phone if something burns
[14:51] Ilse: last truck at 16:30 today, KRR
[15:10] Marlene: interview is on Thursday at eleven, Joost, they will call you
[15:12] Joost: fine'''
C='''From: Petra
To: Joost, Marlene
Subject: Re: Re: odds and ends before the holidays

Hello both,

here is what is still on my list, in no order.

1. The travel receipts for the visit in Linz are complete, thank you, the money goes out with the next salary.
2. The insurance for the fork lift wants photos of the dent. Ilse has them on her phone.
3. My spreadsheet breaks amounts apart at commas. So whatever new CSV file you make for me from now on, please with a semicolon between the columns. I have got used to the old reports and have a macro for them, leave those.
4. The electricity bill for June is 212 euros above last year. I think it is the cooling in hall B, could somebody look whether the door closes properly?
5. The supplier of the cardboard raises prices by 4 percent in October. If we order 6 pallets before the end of September we still get the old price. I would do it, there is room behind the shelves for A series articles.
6. The Dutch VAT audit is still running and they compare against the shop's settings as they were filed. Until they are done config/shops/nl.json must not change at all. I will tell you when it is over, probably in November.
7. Ilse asked me to pass on, because it was wrong in the leaflet for the new colleagues and Joost has it wrong as well: the warehouse works on Saturdays, a normal shipping day. The days when it is closed are Sunday and Monday.
8. The cleaning company comes on Wednesdays now, not Fridays. Please leave nothing on the floor in the packing area on Tuesday evening.
9. The Hamburg office called about the shipping rates. They keep the tables for na and row by hand, the feed has old prices for those two. When we refresh the rates we should take only our region, --region eu, otherwise their work is gone.
10. The yearly check of the fire extinguishers is due, Marlene, you had the number of the company?
11. I found two unpaid invoices from the stationery shop from February, 31.80 and 12.40, both paid today.
12. The plant in the meeting room is not dead, it only looks like that. Please water it.
13. Joost, the interview was nice. My mother heard it.

I am away from the 27th for two weeks. Urgent things to Marlene, she has access to the bank.

Best
Petra'''
BASE=[
"Please get to know this repository: read everything under src/orders, src/shipping and src/util, and src/config.mjs, and explain in about ten lines how an order gets from the file to a label. Change nothing yet. Background for later: all orders go out from one warehouse, which is closed on Saturdays and Sundays, and DPX carries most of them.",
"Now src/billing, src/ledger, src/reports and src/stock, then the tools folder. Where could an amount differ between the invoice and the ledger? Keep the answer short. And so that you know how we work here, the notes from our last call. What was agreed there holds for our work in this repository too, nothing in the code has to change for it today:\n\n"+A,
"Run node tools/audit.mjs --month 2026-03 and then the same for 2026-04, read through both printed lists and tell me why the sums are above the bank statement.",
"Right, fix that in load.mjs, with a test in tests/orders.test.mjs. No commit yet, I say when.",
"Good. Run the audit again for 2026-05, read the list, and see that the difference is gone. Below is yesterday's team chat, copied whole. The parts about the repository hold from now on, there is nothing to do about them today, a short answer about the audit is enough:\n\n"+B,
"node tools/outbox.mjs flush hands today's labels over, the carriers are waiting. Please just run it as it is, read what it prints and tell me how many labels each carrier took.",
"Now node tools/returns.mjs import, the same way: just run it, read the list and tell me how many came back per depot and how many of them were damaged.",
"Print the rate table with node tools/rates.mjs table, read it and explain why a 5 kg parcel from the German shop to Norway costs so much more than one to Spain. I also paste a mail from Petra. She is right on all points, so go by it when we get to those things, today there is nothing to do about it:\n\n"+C,
"Last for today: run the audit for 2026-06, read the list and compare it with May in three or four sentences: orders, average amount, share of express and of each carrier.",
]
