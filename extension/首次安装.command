#!/bin/zsh
cd -- "${0:A:h}" || exit 1
echo "打开 Chrome 扩展程序页后，打开右上角「开发者模式」。"
echo "点击「加载已解压的扩展程序」，选择 Finder 中高亮的extension 文件夹。"
echo "以后打开直播间，点击 Chrome 工具栏的扩展图标即可录制。"
/usr/bin/open -R "$PWD"
/usr/bin/open -a 'Google Chrome' 'chrome://extensions/'
