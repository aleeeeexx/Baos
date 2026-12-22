// 从动画规格和图集导出循环预览以及静态回退。
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
let specs = try JSONDecoder().decode([String:[String:Int]].self, from:Data(contentsOf:URL(fileURLWithPath:"动画规格.json")))
for (name,c) in specs {
 let w=c["width"]!, h=c["height"]!, count=c["frames"]!, cols=c["columns"]!
 let url=URL(fileURLWithPath:name+"-序列帧.png")
 let src=CGImageSourceCreateWithURL(url as CFURL,nil)!
 let image=CGImageSourceCreateImageAtIndex(src,0,nil)!
 precondition(image.width==w*cols && image.height==h*((count+cols-1)/cols))
 let file=URL(fileURLWithPath:name+".gif")
 let dest=CGImageDestinationCreateWithURL(file as CFURL, UTType.gif.identifier as CFString,count,nil)!
 CGImageDestinationSetProperties(dest,[kCGImagePropertyGIFDictionary:[kCGImagePropertyGIFLoopCount:0]] as CFDictionary)
 for i in 0..<count {
  autoreleasepool{
   let frame=image.cropping(to:CGRect(x:i%cols*w,y:i/cols*h,width:w,height:h))!
   let ctx=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:0,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue)!
   ctx.draw(frame,in:CGRect(x:0,y:0,width:w,height:h))
   let out=ctx.makeImage()!
   let delay=1.0/Double(c["fps"]!) + (i==count-1 ? Double(c["hold"]!)/1000 : 0)
   CGImageDestinationAddImage(dest,out,[kCGImagePropertyGIFDictionary:[kCGImagePropertyGIFDelayTime:delay]] as CFDictionary)
   if i==c["poster"]! {
    let still=CGImageDestinationCreateWithURL(URL(fileURLWithPath:name+"-静帧.png") as CFURL,UTType.png.identifier as CFString,1,nil)!
    CGImageDestinationAddImage(still,out,nil);precondition(CGImageDestinationFinalize(still))
   }
  }
 }
 precondition(CGImageDestinationFinalize(dest))
 precondition(CGImageSourceGetCount(CGImageSourceCreateWithURL(file as CFURL,nil)!)==count)
 print(name,count)
}
