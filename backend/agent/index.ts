import { type ChatToolMessage, type ChatFunctionTool, type ChatMessages, type ChatToolCall } from "@openrouter/sdk/models";
import { OpenRouter } from "@openrouter/sdk";
import { $ } from "bun";
import { boolean, object, properties } from "zod";
import { is } from "zod/locales";

const apiKey = process.env.key
if(!apiKey){
    throw new Error("no api key found")
}

const openrouter = new OpenRouter({
    apiKey
})

const toolSchema:ChatFunctionTool[] = [
    {
        type:"function",
        function:{
            name:"TerminalTool",
            description:"terminal agent",
            parameters:{
                type:"object",
                properties:{
                    command:{
                        type:"string",
                        description:"full commands to run on terminal directly, example : ls, pwd, etc, you can combine with && and paste the result into a file using > tee commands as well"
                    }
                }
            }
        }
    }
]

const toolsMap:Record<string, Function> = {
    "TerminalTool":TerminalTool
}

const history:ChatMessages[] = [
    {
        role:"system",
        content:`you are terminal coding agent with following tools ${toolSchema}`
    }
]

async function callLLM(history:ChatMessages[]){
    const res = await openrouter.chat.send({
        chatRequest:{
            messages:history,
            maxTokens:2000,
            model:"openrouter/auto",
            stream:false
        }
    })

    return res
}

async function TerminalTool(cmd:string){
    const res = await $`${cmd}`.text()

    return res
}

async function toolRouter(toolCall:ChatToolCall){

    const args = JSON.parse(toolCall.function.arguments)
    const callingTool = toolsMap[toolCall.function.name]
    if(!callingTool){
        throw new Error("tool not found")
    }

    const result = await callingTool(args)
    return {
        role:"tool",
        content:String(result),
        toolCallId:toolCall.id
    }satisfies ChatToolMessage;
}

async function agenticLoop(prompt:string){
    let maxIterations = 25, currentIteration = 1
    let isFinished:boolean = false 

    history.push({
        role:"user",
        content:prompt
    })

    while(!isFinished && maxIterations > currentIteration){

        const res = await callLLM(history)
        const choice = res.choices[0]
        if(!choice) {
            throw new Error("no choice no response")
        }
        
        history.push(choice.message)

        const toolCalls = choice.message.toolCalls
        if(!toolCalls){
            isFinished = true
            break
        }

        for(const toolcall of toolCalls){
            const res = await toolRouter(toolcall)
            history.push(res)
        }

        currentIteration++;
    }
}

