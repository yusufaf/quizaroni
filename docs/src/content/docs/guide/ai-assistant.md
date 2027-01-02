---
title: AI study assistant
description: Chat about a set, get quizzed and generate cards with your own OpenAI, Anthropic or Google Gemini key.
sidebar:
  order: 11
---

:::note
Available when your server has AI chat turned on, which is the default. Admins: see [`QZ_AI_CHAT`](/self-host/configuration/#qz_ai_chat).
:::

The assistant can see every card in the set you have open. It can answer questions, quiz you, explain a card, sum up key concepts, and suggest new cards.

It uses your own API key from OpenAI, Anthropic or Google Gemini, so you pay the provider directly.

The assistant is off for [sets with key terms from an OpenStax textbook](/guide/textbooks/), because OpenStax doesn't allow its books in AI tools. The set's page names the book and says that the assistant is off. This covers the whole set, including cards you added yourself.

## Add your key

1. Get an API key from your provider.
2. Go to **Settings** and open the **AI Settings** tab.
3. Choose the **AI Provider** and **Model**, paste the key into **API Key**, and select **Save Key**.
4. Select **Test Connection** to check it works.

The key is saved in this browser only. It's scrambled there, but that doesn't stop someone who can use your browser profile from reading it, so don't save it on a shared computer. It isn't saved on the server, but it's sent through your Quizaroni server to the provider with each request. On another device or browser, add it again.

## Use the assistant

On a set's page, select **AI Study Assistant**: a tab on the edge of the screen, or a button above the cards on a phone or tablet. Pick a mode:

- **Chat**: ask anything about the set.
- **Quiz Me**: the assistant asks you questions.
- **Explain**: go deeper into a card. You can also select the speech bubble button on any card.
- **Key Concepts**: select **Generate Key Concepts** for a summary.
- **Suggest Cards**: select **Generate Cards**, then add the ones you want to the set.

![The AI Study Assistant open beside a set's page. Chat is chosen, and a question about two cards has been answered.](../../../assets/guide/ai-assistant.png)

Chats are kept in this browser, per set. Each person can send 15 requests a minute.
