import type { SimulationId } from "../../materials/types";

/**
 * What each built-in simulation shows, for the chat context. The LLM only sees
 * the current settings otherwise. Shortened from the descriptions the course
 * importers use (`imageDescriptionForLLM` in tools/argumentation and tools/ccm).
 */
export const SIMULATION_NOTES: Record<SimulationId, string> = {
    "dark-room-v1":
        "模擬：黑暗箱中的玩偶。玩偶本身不發光，左側有一盞 LED 燈，觀察者在右側。學生可以開關 LED（led）、放入或移除 LED 與玩偶之間的不透明隔板（partition），也可以旋轉、縮放場景。展示照明不列入光學計算，並忽略箱壁的二次反射；光路線表示光的傳播方向。",
    "ccm-heart-v1":
        "模擬：心臟如何推送血液。以慢速、加上標籤的動畫呈現完整心搏循環，包括心房與心室收縮、瓣膜開合和血液流動方向。圖左是人體右側；藍色是低含氧血，紅色是高含氧血。position 是播放位置，speed 是播放速度。",
    "ccm-marrow-v1":
        "模擬：骨髓造血。依序有四個階段：紅骨髓內的造血微環境、血球發育與分化、成熟血球穿過血竇進入血管、隨血流運送至全身。position 是目前的階段（從 0 開始），speed 是播放速度。",
};
