import express from "express"
import { Stagehand } from "@browserbasehq/stagehand"
import { main } from "./stagehand"

const app = express()
 app.use(express.json())

app.listen(3000, ()=>{console.log("Be is running on 3k")})

app.post("/", async (req, res)=>{
    const {prompt} = req.body
    const result = await main(prompt).catch((err)=>{
        console.log(err)
    })
    return res.json({
        result
    })
})

