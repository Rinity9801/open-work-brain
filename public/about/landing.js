// Use the same language setting as the job board, including its browser-language default.
import {setupLanguage} from '/language.js?v=landing-1'

setupLanguage()
document.querySelector('#language-switch').hidden = false
