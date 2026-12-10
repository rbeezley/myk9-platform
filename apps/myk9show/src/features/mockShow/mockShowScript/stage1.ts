/** Stage 1 of the script. Words are the owner's; keep them in step with docs/operations/mock-show-test-sheet.md. */
import type { MockShowStage } from './types';

export const STAGE_1: MockShowStage = {
  title: 'Stage 1: Set up the show, at home (tasks 1 to 7)',
  intro: 'On your own, at your own pace, over a few days.',
  tasks: [
    {
      number: 1,
      name: 'Set up the show',
      steps: [
        {
          id: '1.1',
          text: 'Create a new show for the club. Give it the past show\'s name with "practice" on the end.',
          shouldSee: 'the show listed as a draft.',
        },
        {
          id: '1.2',
          text: 'Add two trials. Date the first on your practice show day and the second on the day after.',
          shouldSee: 'both trials with the right dates.',
        },
        {
          id: '1.3',
          text: 'Add the classes from the past show to each trial.',
          shouldSee: 'every class from the past premium, in the right trial.',
        },
        {
          id: '1.4',
          text: "Give every class its judge from the past show. Where the app asks for a judge's email, use your own.",
          shouldSee: "each class showing its judge's name.",
        },
        {
          id: '1.5',
          text: 'Set the entry fees, and the dates entries open and close. Open them today.',
          shouldSee: 'fees that match the past premium.',
        },
        {
          id: '1.6',
          text: 'Set the starting armband number you would normally use.',
          shouldSee: 'the same number when you open the show again.',
        },
        {
          id: '1.7',
          text: 'On one of your chosen classes, set the Entry limit to the number of dogs that class had at the real show, and turn on Allow waitlist.',
          shouldSee: 'the limit and the waitlist still set when you open the class again.',
        },
        {
          id: '1.8',
          text: 'Read the whole show against the past premium.',
          shouldSee: 'every class, judge, date and fee matching.',
        },
      ],
    },
    {
      number: 2,
      name: 'Publish it and open entries',
      steps: [
        {
          id: '2.1',
          text: "On Show Desk, find what is still needed before you can publish (in the box near the top, or in the Ready for show day checklist in the last week before the show). Most items have a Fix it. Work through each one. If it asks for club approval, leave that to Richard. If it asks for the club's bank account or payouts, set that up yourself from the Payments tab on your club's page. This is a test, so use Stripe's test data, never a real bank account or your real ID numbers: SSN 000-00-0000, any test phone number with the code 000000, and the Use test account choice on the bank screen. If you get stuck, stop and call Richard. The premium line clears in 2.2.",
          shouldSee: 'each line clear as you finish it.',
        },
        {
          id: '2.2',
          text: 'Create the premium and read it through.',
          shouldSee: 'the right club, dates, judges, classes and fees.',
        },
        {
          id: '2.3',
          text: 'Publish the show.',
          shouldSee: 'the show marked as published and taking entries.',
        },
        {
          id: '2.4',
          text: "Open the show's own link in a private browser window, where you are not signed in. A practice show is kept off the public list of shows, so use its link.",
          shouldSee: 'what a stranger would: dates, classes, fees and how to enter.',
        },
      ],
    },
    {
      number: 3,
      name: 'Key in the mail-in entries',
      steps: [
        {
          id: '3.1',
          text: 'With Add entry, key in the first dog from your first class. The owner and the dog are both new. Give the owner a full street address and the dog its registration number. Leave the email blank.',
          shouldSee: 'an entry form with the owner, the dog, the class and the fee.',
        },
        {
          id: '3.2',
          text: 'Key in every other dog in your chosen classes, at least 10 dogs in all.',
          shouldSee: 'the same number of dogs in each class as at the real show.',
        },
        {
          id: '3.3',
          text: 'Make sure one owner has two dogs entered.',
          shouldSee: "both dogs on that owner's one form.",
        },
        {
          id: '3.4',
          text: 'Make sure one dog is entered in classes in both trials.',
          shouldSee: 'the fee for each trial added up on the form.',
        },
        {
          id: '3.5',
          text: 'Make sure one dog is handled by someone who is not its owner.',
          shouldSee: 'the owner and the handler both named.',
        },
        {
          id: '3.6',
          text: 'Record one form as paid by check, with the check number, and one as paid in cash.',
          shouldSee: 'how each was paid, and nothing still due.',
        },
        {
          id: '3.7',
          text: 'Leave one form unpaid.',
          shouldSee: 'the amount still due on that form.',
        },
        {
          id: '3.8',
          text: 'Start adding an owner who is already in, by typing the name and street address of the owner from 3.1 again.',
          shouldSee: 'the app offer the person already there, not make a second one.',
        },
        {
          id: '3.9',
          text: 'Add up the fees for three forms yourself, from the premium.',
          shouldSee: 'the same totals on the forms.',
        },
      ],
    },
    {
      number: 4,
      name: 'Enter online as an exhibitor',
      steps: [
        {
          id: '4.1',
          text: 'Sign out. Sign up as a new person with your second email address.',
          shouldSee: 'an email at that address to confirm it, and then be able to sign in.',
        },
        {
          id: '4.2',
          text: 'Add a dog. A made-up one is fine.',
          shouldSee: 'the dog listed under your name.',
        },
        {
          id: '4.3',
          text: 'Open the practice show from its link and enter the dog in two classes.',
          shouldSee: 'both classes and the total before you pay.',
        },
        {
          id: '4.4',
          text: 'Pay with the test card.',
          shouldSee: 'the app again, with the entry shown as paid.',
        },
        {
          id: '4.5',
          text: 'Check your second inbox.',
          shouldSee: 'a receipt naming the show, the classes and the amount.',
        },
        {
          id: '4.6',
          text: 'Sign back in as the secretary. Find the new online entry and accept it.',
          shouldSee: 'the entry accepted, with an armband number.',
        },
        {
          id: '4.7',
          text: 'Check the second inbox again.',
          shouldSee: 'a confirmation with the armband number, the judge and the address.',
        },
      ],
    },
    {
      number: 5,
      name: 'Enter two dogs for one owner in the same class',
      steps: [
        {
          id: '5.1',
          text: 'As the exhibitor, add a second dog and enter both dogs in one class.',
          shouldSee: 'the app ask who will handle the second dog.',
        },
        {
          id: '5.2',
          text: 'Pay with the test card.',
          shouldSee: 'both entries shown as paid.',
        },
        {
          id: '5.3',
          text: 'Still as the exhibitor, enter one dog in the class you put a limit on. It is already full.',
          shouldSee: 'the app say the class is full and put the dog on the waitlist.',
        },
        {
          id: '5.4',
          text: "As the secretary, open that owner's entry form.",
          shouldSee:
            'both dogs with their handlers. The waitlisted dog shows on the class waitlist, not on the form.',
        },
      ],
    },
    {
      number: 6,
      name: 'Change something',
      steps: [
        {
          id: '6.1',
          text: 'Move one mail-in dog up to another class.',
          shouldSee: 'the dog in the new class and gone from the old one.',
        },
        {
          id: '6.2',
          text: 'Withdraw one dog from the full class, as if the dog came into season.',
          shouldSee:
            'the dog marked withdrawn, and the class one short of its limit, with 1 spot open on the waitlist.',
        },
        {
          id: '6.3',
          text: 'Give the open place to the waitlisted dog. As the exhibitor, take the place and pay with the test card. The app may have offered it already. If so, carry on as the exhibitor.',
          shouldSee: 'the dog in the class, paid, with an armband number.',
        },
        {
          id: '6.4',
          text: "Withdraw one of the exhibitor's paid online entries and decide its refund.",
          shouldSee:
            "the refund on the form, and the exhibitor's own page saying withdrawn and refunded.",
        },
        {
          id: '6.5',
          text: 'Change the judge on one class the online exhibitor is entered in.',
          shouldSee: 'an email in the second inbox naming the new judge.',
        },
        {
          id: '6.6',
          text: 'Make each change that really happened at the past show, from your list.',
          shouldSee: 'each one done. Write down any the app could not do.',
        },
        {
          id: '6.7',
          text: 'As the exhibitor, look at your entries.',
          shouldSee: 'everything the secretary changed.',
        },
      ],
    },
    {
      number: 7,
      name: 'Get ready for show day',
      steps: [
        {
          id: '7.1',
          text: "Print the judge's paperwork for the first trial, on your show printer. Send Richard a photo of one page.",
          shouldSee:
            'a scoresheet for each class, every running dog in order, no withdrawn dog, nothing cut off.',
        },
        {
          id: '7.2',
          text: 'Print the check-in sheet and the catalog. Send Richard a photo of each.',
          shouldSee:
            "the same dogs and classes as the real show's catalog for your chosen classes.",
        },
        {
          id: '7.3',
          text: 'Print armband labels, if your club uses them. Send Richard a photo.',
          shouldSee: 'the labels line up on your label sheets.',
        },
        {
          id: '7.4',
          text: 'Find the access codes for your judges.',
          shouldSee: 'one code for each judge.',
        },
        {
          id: '7.5',
          text: 'On the laptop you take to shows, save the show for show day.',
          shouldSee: 'the app say the show is saved on this device.',
        },
        {
          id: '7.6',
          text: 'Tell Richard stage 1 is done.',
        },
      ],
    },
  ],
};
