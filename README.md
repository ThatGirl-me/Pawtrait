
<p align="center">
  <img src="https://puppy.im/images/pawtraitlogo.png" width="100%">
</p>

<h1 align="center">Pawtrait 🐾</h1>

<p align="center">
  <b>Image Generation Extension for SillyTavern</b><br/>
  Made with paws, dreams, Redbull and a hint of chaos ✨
</p>

<p align="center">
<img src="https://img.shields.io/github/stars/ThatGirl-me/Pawtrait?style=for-the-badge&label=%E2%AD%90%20stars&color=ff9ecf">
<img src="https://img.shields.io/github/forks/ThatGirl-me/Pawtrait?style=for-the-badge&label=%F0%9F%8D%B4%20forks&color=ffb7d5">
<img src="https://img.shields.io/github/last-commit/ThatGirl-me/Pawtrait?style=for-the-badge&label=%F0%9F%93%85%20last%20commit&color=ffa6cc">
<img src="https://img.shields.io/badge/🦴%20version-v2.3.2-ff9ecf?style=for-the-badge&color=ffa6cc">


</p>

---

## 🐾 About Pawtrait

**Pawtrait** is a SillyTavern extension that blossoms your roleplay into *beautiful visuals*.

Imagine clicking a little paw, then —

✨ a dramatic scene  
✨ a soft anime portrait  
✨ a cozy character moment  

— *boom* — generated straight from your chat.

Built for storytellers, world-builders, and emotional girls with a love for visuals.  
Made with paws. Made with love. 🐾💗

---
## 🔄 Updates 

### 🆕 What’s New — v2.3.2

- **Text models now get the whole character description.** Summarize sent only the first 500 characters, and the Characters tab loaded only 1,000.
- Did you press Save on such a shortened description? If you had not edited it, the whole card is used again. If you had, press Reset to load the whole card.
- In group chats, Summarize now knows what the characters who speak look like.
- Descriptions are also found when your app loads characters only when needed (lazyLoadCharacters), and text inside code blocks is no longer dropped.

### Earlier — v2.3.1

- **The gallery now saves the whole prompt.** Before, it kept only the first 200 characters, so **Use this prompt again** brought back only a part. Pictures you already have keep their short version, because the rest was never saved.
- Paint the last message and /pawtrait now save the prompt that was sent, not the chat text it was made from.

### Earlier — v2.3.0

- **New instructions for Summarize, Enhance and Write it for me**, based on what OpenAI, Google, Black Forest Labs, Qwen and NovelAI recommend today. They pick one clear moment, show only who is there, and use only what a camera would see from a character card.
- **Prompts now fit your image model.** Most models get sentences, SDXL and anime models get tags, and each NovelAI version gets its own layout, quality tags and negative prompt. If the guess is wrong, change it in Settings → Text AI → Prompt style.
- Character descriptions no longer push your own words out of a long prompt, and are not added again after Enhance.
- With several messages, Summarize now knows who said what, and keeps the newest text when it has to shorten.
- **Did you write your own instructions? They stay.** Only untouched ones were replaced. To try the new ones, press Reset instructions.
- The standard style is now "Detailed illustration." and the standard longest prompt is 3000 characters, unless you had changed them.

### Earlier — v2.2.0

- **New look: Sketchbook.** Paper, tape and pencil lines, with a day and a night version that follow your app. Prefer your app's own colors? Choose Settings → Look → Match my app.
- **Open big:** Pawtrait can fill a large window, with the picture on one side and the controls on the other. The button is in the panel, and Pawtrait is also in the magic wand menu next to the chat box.
- **Four tabs instead of six.** Create is what Studio was. Connection, Generation and Logs are now sections of Settings. Every setting is still there, and your saved ones carry over.
- Choose who is in a picture by clicking their faces, and its shape by clicking Tall, Square or Wide.
- The gallery has bigger pictures, and **Use this prompt again** puts an old prompt back into Create.

### Earlier — v2.1.0

- **Summarize, Enhance and Auto negative can use your connection profiles.** Pick one under Settings → Text AI → Who writes? It uses the profile's own model and key, so your image provider no longer has to offer chat models.
- If Auto-Summarize fails, a message now says why. Before, the plain message text was used without telling you.

### Earlier — v2.0.0

Everything from v1.4.0 to v1.7.0 below, released together: direct NovelAI, newer OpenRouter and NanoGPT image APIs, a gallery stored as files, and many fixes. Pawtrait is now tested automatically with SillyBunny's staging branch and SillyTavern's release version.

### Earlier — v1.7.0

- **Gallery images are now files** in `user/images/pawtrait-gallery` instead of being stored inside your settings, which keeps settings small and saving fast.
- Your existing gallery moves over by itself the first time you load this version. An image only leaves your settings once its file is confirmed complete, and an interrupted move carries on next time.
- Deleting a gallery image, or Clear All, also deletes its file. Images in your chats are separate copies and stay.
- The gallery still lists the newest 50 images. Files of older ones now stay in the folder.

### Earlier — v1.6.0

- **OpenRouter and NanoGPT now use their newer image APIs.** On OpenRouter this adds many models that never showed up before, such as FLUX, Seedream, Recraft and Qwen.
- For both, the ratios, sizes and number of reference images come from the provider's own model list instead of guesses. Press **Fetch Models** if a new model is missing.
- When a model offers exact pixel sizes, only the sizes that fit the chosen aspect ratio are shown.
- Upscalers, background removers and vector (SVG) models are hidden, because they need no prompt or make files SillyTavern cannot store.
- Negative prompt is hidden on OpenRouter, because its image API does not take one.
- 21:9 now works. It used to turn into 1:1 on Gemini models.

### Earlier — v1.5.0

- Error messages now name the provider and the reason, and show what the model said when it answers with text instead of an image.
- More image reply formats are understood on every provider.
- Behind the scenes, the code is split into small files, one per provider.

### Earlier — v1.4.0

- **NovelAI, directly:** V5, V4.5, V4 and V3 models, with separate character prompts, negative prompt, steps, guidance, sampler and seed. See [NovelAI](#-novelai) below.
- **Security fix:** prompts and names can no longer run code in the gallery or popups.
- The 🐾 button now also appears on your own messages and on older messages you load.
- Studio prompts are kept after a reload, and Fetch Models says whether it worked.
- 1K/2K/4K sizes now work on current Gemini image models (3 Pro, 3.1 Flash, Nano Banana 2.1 and 3).
- Images are saved with the right file type, and the Pollinations key is no longer part of the web address.

### Earlier — v1.0.3

Pawtrait v1.0.3 brings more control, more clarity, and more prompt magic ✨


✨ New & Improved

1. 👤 Include Persona (User) Toggle
     - Added include_persona option so you can generate images without your user persona when you want pure character-focused visuals.

2. 🧠 Editable Summarizer System Prompt
     - The AI summarizer now has a fully editable system prompt template, giving you complete control over how prompts are crafted.

3. 🎯 Smarter Summarizer Model Selection
     - Summarizer models are now provider-specific

   - Shows top 5 recommended models by default

   - Includes a toggle to show all available models if you want full power-user access

   - This update makes Pawtrait more flexible for both cozy storytelling and precision prompt crafting 🐾💗



---


## ✨ Features

- 🐕 Multi-provider image generation  
- 🖼️ Avatar references for character consistency  
- 🧾 Optional AI summarizer to craft clean prompts  
- 📚 Context depth (multi-message scenes)  
- ♻️ Previous image recall for continuity  
- 🗂️ Built-in gallery  
- ⌨️ Slash commands  
- 🐾 One-click generate buttons under messages


Providers supported:
- NanoGPT
- OpenRouter
- LinkAPI.ai
- NovelAI
- Pollinations.ai
- Custom OpenAI-compatible endpoints

---

## 📦 Installation

### Via SillyTavern

1. Open SillyTavern
2. Go to Extensions
3. Click Install Extension
4. Paste:

https://github.com/Cheesedozer/Pawtrait-API-Endpoint-fix

5. Reload

---

## 🚀 Quick Start

1. Open **Extensions → Pawtrait 🐾**
2. Go to **Settings**
3. Pick a **Provider**
4. Paste your **API Key**
5. Hit **Fetch Models**
6. Pick your **Model**

Then:
✨ Describe a picture in **Create** and press **Paint it**  
✨ Or click 🐾 under a message  
✨ Edit prompt (optional)  
✨ Generate and enjoy 🎨

---

## 🗂️ The four tabs

### 🖌️ Create
- Describe a picture, click the faces of who is in it, pick a shape, and press **Paint it**
- **Enhance** lets AI improve your prompt
- Styles, artists, negative prompt and NovelAI's own controls are in the sections below the button
- **Open big** gives you more room

### ⚙️ Settings: Image provider and Text AI
- Choose Provider
- Add API Key (per provider)
- Fetch Models
- Let AI turn chat text into image prompts, with your image provider or one of your connection profiles

### 👤 Characters
- Add your **Character visual overrides**
- Add **Persona visual overrides**
- Store per-character/paw

### 💬 Settings: Painting from chat
- Aspect ratio
- Context message depth
- Use avatar references
- Include persona/character visuals
- Link with previous image
- Style/system prefix
- Prompt length cap


### 🖼️ Gallery
- Browse your newest 50 images
- Click one to see it large or use its prompt again
- Delete individual or clear all
- Files are in `user/images/pawtrait-gallery`. SillyTavern's clean-up tool (Data Maid) lists them as unused because it only checks chats, so skip that folder there.
- Versions before 1.7.0 cannot show these images, but the files stay in the folder.


---

## 🐶 Usage

### 🐾 From Message
Click the **paw icon (🐾)** under any message to spawn new art.

Perfect for:
- Dramatic scenes  
- Intimate glances  
- Cute outfits  
- Quiet moments  
- …all the soft and chaotic feelings 💗

### ⌨️ Slash Commands

```text
/pawtrait soft pastel anime portrait, gentle lighting
/pawimg cinematic rain, neon glow, dramatic vibe
```

---

### 🎨 NovelAI

1. In NovelAI, open **User Settings → Account** and get a **Persistent API Token**.
2. In Pawtrait, choose **NovelAI** as the provider, paste the token and click **Fetch Models**.

- Write `scene | girl, red hair | boy, blue coat` to give each character their own prompt (V4 and newer; up to 6 characters, or 22 on V5).
- Every size Pawtrait offers is one megapixel or less. More than 28 steps costs Anlas, and V5 also has a usage limit on Opus.
- Outside Create there is no negative prompt box, so a short standard one is used.
- Reference images are not supported yet.
- Summarize and Enhance use NovelAI’s own text models with the same token.

---

### 🔐 Privacy

- API keys are saved as plain text in your SillyTavern settings file, so don’t share that file
- Requests go only to your selected provider
- Just paws & pixels 🐾

---

## 📸 Reference Images (Heads Up!)

Not all models can accept reference images (avatars / previous art).

If you want consistency — choose a model that supports it.

Pawtrait shows support indicators so you’ll always know!


## 🩹 Troubleshooting

### No Models
- Check key
- Fetch again

### Bad Output
- Enable visuals
- Change model

---

## 💖 Contributing

PRs welcome with open paws 🐾

---

## 📜 License

MIT
Play nice. Be kind. 🐾💗

---

## ❤ Author

Made by ThatGirl / Puppy

For storytellers, dreamers, and soft girls with messy imaginations 🐾✨

“Made with paws and spite.”

---

### 🛠️ For developers

There is no build step. `index.js` starts the extension, and the rest is in `src/`:

- `src/catalog.js`: reads what each OpenRouter and NanoGPT model accepts from their model lists.
- `src/gallery.js`: the gallery and its files.
- `src/prompts.js`: every instruction for text models, and what each kind of image model wants to read, with sources.
- `src/panel.js` and `src/studio.js`: the panel, the large window and the Create tab.
- `style.css`: the colors are at the top, once for each look.
- `fonts/`: Gaegu and Nunito, included so that nothing loads from another website. Both use the SIL Open Font License, which is in the same folder.
- `src/providers/`: one file per provider. `index.js` there explains how to add one.
- `src/image-request.js`: builds the request that every provider receives.
- `src/host.js`: everything imported from SillyTavern or SillyBunny.

Tests need Node 22.15 or newer. None of them needs an API key or makes a paid request.

| What it checks | Command |
| - | - |
| Pawtrait's own code | `node --test "tests/*.test.mjs"` |
| Loading and making images inside a real SillyBunny or SillyTavern | `HOST_DIR=../SillyBunny node --test tests/host/load.mjs` |
| Today's OpenRouter and NanoGPT model lists | `node --test tests/live/model-lists.mjs` |

The second one needs a SillyBunny or SillyTavern folder with its packages installed, plus Playwright: `npm install --no-save playwright && npx playwright install chromium`. It uses a temporary data folder, so your chats and settings are not touched.

GitHub runs the first two on every push, with SillyBunny's staging branch and SillyTavern's release branch, and all three every Monday (`.github/workflows/tests.yml`).
