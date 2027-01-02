---
title: Classes for teachers
description: Create a class, invite students, share sets, assign study and follow progress.
sidebar:
  order: 7
---

:::note
Available when your server has Classes turned on. Admins: see [`QZ_CLASSES`](/self-host/configuration/#qz_classes), [`QZ_STREAM`](/self-host/configuration/#qz_stream) for the class stream, and [`QZ_LEADERBOARDS`](/self-host/configuration/#qz_leaderboards) for leaderboards.
:::

## Turn on teacher features

1. Go to **Settings** and open the **Account** tab. You can also get there from the link next to **Do you teach?** on the **Classes** page.
2. Under **Teacher**, select **Ask to be a teacher**. An admin approves the request under **Teacher requests**.

Some servers let you switch it on yourself. Then the button reads **Turn on teacher features**.

## Create a class

1. Select **Classes** in the top bar.
2. Select **Create class**, enter a **Class name** and select **Create**.

The class opens with its tabs: **Sets**, **Assignments**, **People**, and **Stream** when the server has it.

## Invite students

Under **Invite students** you'll find three ways in:

- **Class code**: eight characters students type under **Join a class**. Select **Copy code**.
- **Join link**: the same code as a link. Select **Copy link**.
- A QR code that students can scan.

![The Invite students panel: the class code, the join link and a QR code, each with its own button, and the switch that turns the code off.](../../../assets/guide/class.png)

### Show, print or download the QR code

Under the QR code, select **Enlarge, print or download**. The QR code, class code and address fill the window, ready for a projector. From there:

- **Print** makes a one-page poster for the wall.
- **Download QR code** saves the QR code as an image for slides or a handout. Put the class code next to it, for students who can't scan.

Posters and images stop working when you select **New code**, when the code expires, or while you have it turned off.

:::tip
If your students don't have accounts yet, a class of about 30 can sign up by email together. The server accepts 40 tries from one network, and a school usually counts as one. After that, or before another class starts, wait until nobody has signed up for ten minutes. Logging in, and signing up with Google or GitHub, is limited to ten tries a minute, so do that in small groups.

For more students at once, ask them to sign up at home, or [add them from a spreadsheet](#add-students-from-a-spreadsheet).
:::

### Turn off or replace the code

To stop people joining, turn off **Students can join with this code**. **Change expiry** makes the code stop working after 1, 7 or 30 days.

If a code got out, select **New code**. The old code and join link stop working, and everyone already in the class stays. Tick the box to also revoke the student invite links.

### Invite links

Under **Invite links** you can make a link for one person or one group, with its own **Role** (**Student** or **Co-teacher**), expiry (**Expires in**) and **Max uses**. Select **Create invite link**, then copy it: it's shown only once.

Only the class owner can make **Co-teacher** links, and the person who uses one needs teacher features turned on.

Invite links work even when the class code is off. Select **Revoke** next to a link to cancel it.

### Add students from a spreadsheet

For students who don't have accounts yet:

1. On the **People** tab, select **Add students from CSV**.
2. Select **Choose CSV file**. Put one student per row, up to 100 students at a time. Start the file with a header row, as described in [Columns in the file](#columns-in-the-file).
3. Check the preview, then select **Create 25 accounts** (the number matches your file).
4. Select **Print slips**. Each slip has a username and a temporary password.

![The preview of a CSV file with four students. Two have no username, so theirs say “Assigned automatically”. Create 4 accounts is ready.](../../../assets/guide/add-students.png)

:::caution
The temporary passwords are shown only once. Print the slips before you close the dialog.
:::

Students choose their own password the first time they sign in.

#### Columns in the file

The header row says what each column is. These headings work, in any order, and capitals don't matter:

| Column | Headings |
|---|---|
| Whole name | `Name` or `Full name` |
| First name | `First name`, `First`, `Given name` or `Forename` |
| Last name | `Last name`, `Last`, `Surname`, `Family name` or `Last initial` |
| Username (optional) | `Username` |

- Use either a whole name column, or first name and last name columns. Quizaroni joins the two into one name, such as "Ava Nguyen". A last name column needs a first name column too, or the file is refused.
- `Name` next to only a first name or only a last name column is read as the other half of the name, unless it already has both.
- A heading can start with "Student", as in `Student last name`, or be plural, as in `Given names`.
- Quizaroni makes up a username when it's blank or there's no `Username` column.
- Other columns, such as a student ID, are ignored.

Without a header row, a file with one column is read as names. If there's a second column, choose what they are under **The first two columns are**. Each choice shows an example from your file.

## Share sets

On the **Sets** tab, select **Add sets**, pick sets from your library and select **Add**. Students can study a shared set but not edit it. They can select **Save a copy** to get their own editable copy.

## Assign study

1. On the **Assignments** tab, select **New assignment**.
2. Choose the **Set**, give it a **Title**, and pick a due date under **Due (optional)** if you like.
3. Under **Study settings**, choose the **Allowed study modes** and whether to **Shuffle cards**, use a **Time limit (multiple choice)**, set **Max attempts**, **Hide results from students**, or show a **Target accuracy (%)**.
4. Select **Assign**.

![The New assignment dialog with a set, title and due date. Study settings is open: shuffled, 3 attempts and a target of 80%.](../../../assets/guide/new-assignment.png)

Study runs on each student's device, so these settings guide practice. They aren't a secure test.

An assignment marked **Students can't see this** still has its results, but students can't open it. That happens when its set was removed from the class, the teacher who shared the set left, a moderator hid the set, or the class is archived.

### Follow progress

Select **View progress** on an assignment. **Student progress** lists each student's status, best accuracy, time and whether they were late. **Most-missed cards** shows which cards tripped up the most students. Select **Export CSV** to download the results.

![Progress on an assignment: five students, two of whom met the target and three marked Late, above the two cards missed most.](../../../assets/guide/assignment-progress.png)

### Delete an assigned set

A set can't be deleted while a class has it assigned, because the students' results would go with it. This is also true after you remove the set from the class. If you select several sets and one of them is assigned, none are deleted.

To delete the set anyway:

1. Open the class named in the message and go to the **Assignments** tab.
2. Select **View progress** on each assignment of the set, then **Export CSV** if you want to keep the results.
3. Go back, select the bin icon next to each of those assignments, and confirm with **Delete assignment**. This also deletes the students' results and can't be undone.
4. Delete the set.

Co-teachers can delete only the assignments they created. Ask the class owner to delete the others, or all of them if you're no longer in the class.

If a teacher deletes their account, their sets that are assigned in someone else's class go to that class's owner, so students keep their results. The sets are unpublished, and the teacher's notes, labels and **Important** marks are removed. Classes that only had the set shared, without assigning it, no longer have it.

## Manage people

On the **People** tab, open a person's menu to **Make co-teacher**, **Make student**, **Make class owner** or **Remove from class**. Co-teachers can add sets, remove students and see members' emails. They must have teacher features turned on, too.

## Class stream

The **Stream** tab is a feed for the class. Write in **Announce something to your class** and select **Post**. Select **Pin** to keep a post at the top.

Under **Who can post**, choose **Students can post and comment**, **Students can only comment** or **Only teachers can post and comment**.

## Leaderboard

The **Leaderboard** tab ranks students by **Days studied**, **Study time**, **Sessions finished** or **Cards answered**, for **This week** or **All time**. Under **Set**, choose one of the class's sets or **All sets**.

![The Leaderboard tab, ranked by Cards answered. It names the top three students and how many cards each answered.](../../../assets/guide/leaderboard.png)

- Students are only on it if they join it themselves. You see the same leaderboard as they do.
- It names at most five students, and at most half of those with a score, rounded up. This keeps it from showing who's last, unless only one student has a score. If students are tied and don't all fit, it shows how many there are instead of their names.
- Only study made after joining counts, and only on sets shared with the class.

To turn it off, switch off **Leaderboard for this class**. Earlier scores are kept in case you turn it on again. Study that a student's device hasn't sent by then, such as offline study, isn't counted.

Scores come from each student's device, so use the leaderboard for motivation, not for grades.

## Rename or delete a class

Open **Class options** (the menu next to the class name) and select **Rename** or **Delete class**. Deleting a class removes its assignments and results, but not the study sets.
