import { localBrowser, Page, Stagehand } from "@browserbasehq/stagehand";
import { OpenRouter } from "@openrouter/sdk";
import {
  type ChatFunctionTool,
  type ChatMessages,
  type ChatToolCall,
} from "@openrouter/sdk/models";
import { z } from "zod/v4";

export async function main(prompt: string) {
  const browser = await localBrowser.launch({
    executablePath:
      process.env.CHROME_PATH ??
      "/home/batman/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome",
  });
  try {
    const stagehand = await Stagehand.create({
      browser,
      model: {
        modelName: "google/gemini-3.5-flash-lite",
        apiKey: "",
      },
    });
    console.log("Stagehand session started");
    try {
      //------------------------------------------------------------------//
      const [page] = await browser.context.pages();
      if (!page) {
        throw new Error("page is undefined");
      }
      //------------------------------------------------------------------//

      const res = await agenticLoop(prompt, stagehand);
      return res
    } finally {
      await stagehand.close();
    }
  } finally {
    await browser.close();
  }
}

// main("testing").catch((err) => {
//   console.error(err);
//   process.exit(1);
// });

const openrouter = new OpenRouter({
  apiKey:
    "",
});

async function callLLM(prompt: ChatMessages[]) {
  const res = await openrouter.chat.send({
    chatRequest: {
      messages: prompt,
      stream: false,
      tools,
      maxTokens: 2000,
      model: "openrouter/auto",
    },
  });

  return res;
}

const tools: ChatFunctionTool[] = [
  {
    type: "function",
    function: {
      name: "act",
      description:
        "Perform ONE interaction on the current page, such as click, double click, fill, type, press a key, hover, scroll (scrollTo, nextChunk / prevChunk), select from a dropdown (selectOptionFromDropdown) or drag and drop (dragAndDrop). Describe a single step, not a whole task.",
      parameters: {
        type: "object",
        properties: {
          instruction: {
            type: "string",
            description:
              "One natural-language step, e.g. \"click the 'Submit' button\" or \"type 'laptops' into the search box\".",
          },
        },
        required: ["instruction"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "observe",
      description:
        "Look at the current page and list the elements you can interact with (links, buttons, inputs) without doing anything. Use it to find out what to click or fill before calling act.",
      parameters: {
        type: "object",
        properties: {
          instruction: {
            type: "string",
            description:
              "What to look for, e.g. 'the search box and the filter buttons' or 'links in the navigation bar'.",
          },
        },
        required: ["instruction"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "goto",
      description:
        "Navigate the browser directly to a URL. Use this to open a website or jump to a known page instead of clicking through links.",
      parameters: {
        type: "object",
        properties: {
          url: {
            type: "string",
            description:
              "Full http(s) URL to open, e.g. 'https://www.example.com/search?q=laptops'.",
          },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "extract",
      description:
        "Read information from the current page as text, such as product names, prices or a summary. It does not click or navigate.",
      parameters: {
        type: "object",
        properties: {
          instruction: {
            type: "string",
            description:
              "What to pull from the page, e.g. 'the names and prices of the first 5 products'.",
          },
        },
        required: ["instruction"],
      },
    },
  },
];
let history: ChatMessages[] = [];
history.push({
  role: "system",
  content: `you are browser agent with tools like act, observe, extract,goto,  etc`,
});

async function act(
  stagehand: Stagehand,
  args: { instruction: string },
) {
  const res = await stagehand.act(args.instruction);
  return res;
}
async function observe(
  stagehand: Stagehand,
  args: { instruction: string },
) {
  const res = await stagehand.observe(args.instruction);
  return res;
}
async function goto(
  stagehand: Stagehand,
  args: { url: string },
) {
  const [page] = await stagehand.browser.context.pages();
  if (!page) throw new Error("page is undefined");
  await page.goto(args.url);
  return { navigatedTo: args.url };
}

async function extract(
  stagehand: Stagehand,
  args: { instruction: string },
) {
  return await stagehand.extract(
    args.instruction,
    z.object({ result: z.string() }),
  );
}

const toolsMap: Record<string, Function> = {
  act: act,
  observe: observe,
  extract: extract,
  goto: goto,
};

async function toolsRouter(
  toolCall: ChatToolCall,
  stagehand: Stagehand,
) {
  const callingTool = toolsMap[toolCall.function.name];
  if (!callingTool) {
    throw new Error("no tool found");
  }

  const args = JSON.parse(toolCall.function.arguments);
  const result = await callingTool(stagehand, args);

  return {
    role: "tool",
    content: JSON.stringify(result),
    toolCallId: toolCall.id,
  } satisfies ChatMessages;
}

async function agenticLoop(prompt: string, stagehand: Stagehand) {
  let maxIterations = 25,
    currentIteration = 1;

  history.push({ role: "user", content: prompt });
  while (currentIteration < maxIterations) {
    const message = await callLLM(history);

    const choice = message.choices[0];
    if (!choice) {
      throw new Error("llm did not return choice");
    }
    history.push(choice.message);

    const toolcalls = choice.message.toolCalls;
    if (!toolcalls) {
      console.log("--------------------------------------------------------------")
      console.log(choice.message)
      console.log("--------------------------------------------------------------")
      break;
    }

    for (const toolcall of toolcalls) {
      const result = await toolsRouter(toolcall, stagehand);
      history.push(result);
    }

    currentIteration++;
  }
}
