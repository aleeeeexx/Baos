// 在物料目录运行 swift 导出出场预览.swift
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let source = CGImageSourceCreateWithURL(URL(fileURLWithPath:"出场动画-序列帧.png") as CFURL,nil)!
let image = CGImageSourceCreateImageAtIndex(source,0,nil)!
let specs = try JSONDecoder().decode([String:[String:Int]].self,from:Data(contentsOf:URL(fileURLWithPath:"动画规格.json")))
let spec = specs["出场动画"]!
let w = spec["width"]!, h = spec["height"]!, columns = spec["columns"]!, count = spec["frames"]!
let file = URL(fileURLWithPath:"出场动画.gif")
let dest = CGImageDestinationCreateWithURL(file as CFURL, UTType.gif.identifier as CFString,count,nil)!
CGImageDestinationSetProperties(dest,[kCGImagePropertyGIFDictionary:[kCGImagePropertyGIFLoopCount:0]] as CFDictionary)
let ctx = CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:0,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)!
let box = CGRect(x:0,y:0,width:w,height:h)
for i in 0..<count {
  let frame = image.cropping(to:CGRect(x:i%columns*w,y:i/columns*h,width:w,height:h))!
  ctx.setFillColor(gray:1,alpha:1)
  ctx.fill(box)
  ctx.draw(frame,in:box)
  let delay = 1.0/Double(spec["fps"]!) + (i==count-1 ? Double(spec["hold"]!)/1000 : 0)
  CGImageDestinationAddImage(dest,ctx.makeImage()!,[kCGImagePropertyGIFDictionary:[kCGImagePropertyGIFDelayTime:delay]] as CFDictionary)
}
precondition(CGImageDestinationFinalize(dest))
precondition(CGImageSourceGetCount(CGImageSourceCreateWithURL(file as CFURL,nil)!)==count)
