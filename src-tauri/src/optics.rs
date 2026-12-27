use super::*;
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GdiFlush, GetDC, ReleaseDC,
    SelectObject, SetBrushOrgEx, SetStretchBltMode, StretchBlt, BITMAPINFO, BITMAPINFOHEADER,
    BI_RGB, DIB_RGB_COLORS, HALFTONE, SRCCOPY,
};

// A slightly lower-resolution scene increases blur in DIP while reducing
// capture/filter work. The texture itself retains the scene's colors/refraction.
const FIELD_SAMPLE_WIDTH: i32 = 108;
// Restrict the unblurred desktop showing through the already-blurred surface.
const SCENE_PLATE_ALPHA: f32 = 0.97;

// Only a reduced, blurred texture lives for the duration of an open popup.
pub(super) struct Field {
    w: usize,
    h: usize,
    pixels: Vec<[f32; 3]>,
}
impl Field {
    pub(super) fn sample_size(width: i32, height: i32) -> (i32, i32) {
        let w = FIELD_SAMPLE_WIDTH;
        let h = (height * w / width.max(1)).clamp(32, 256);
        (w, h)
    }
    pub(super) unsafe fn read(x: i32, y: i32, width: i32, height: i32) -> Option<Self> {
        let (w, h) = Self::sample_size(width, height);
        let screen = GetDC(None);
        if screen.is_invalid() {
            return None;
        }
        let dc = CreateCompatibleDC(Some(screen));
        if dc.is_invalid() {
            ReleaseDC(None, screen);
            return None;
        }
        let mut ptr = std::ptr::null_mut();
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as _,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut result = None;
        if let Ok(bmp) = CreateDIBSection(Some(screen), &info, DIB_RGB_COLORS, &mut ptr, None, 0) {
            let old = SelectObject(dc, bmp.into());
            if !old.is_invalid() && !ptr.is_null() {
                SetStretchBltMode(dc, HALFTONE);
                let _ = SetBrushOrgEx(dc, 0, 0, None);
                if StretchBlt(dc, 0, 0, w, h, Some(screen), x, y, width, height, SRCCOPY).as_bool()
                    && GdiFlush().as_bool()
                {
                    let raw = std::slice::from_raw_parts(ptr.cast::<u32>(), (w * h) as usize);
                    result = Some(Self::blur(
                        w as usize,
                        h as usize,
                        raw.iter().map(|v| channels(*v)).collect(),
                    ));
                }
            }
            if !old.is_invalid() {
                SelectObject(dc, old);
            }
            let _ = DeleteObject(bmp.into());
        }
        let _ = DeleteDC(dc);
        ReleaseDC(None, screen);
        result
    }
    pub(super) fn blur(w: usize, h: usize, mut pixels: Vec<[f32; 3]>) -> Self {
        let mut dest = pixels.clone();
        for _ in 0..2 {
            for (step, len, lines, stride) in [(1, w, h, w), (w, h, w, 1)] {
                for line in 0..lines {
                    let start = line * stride;
                    for i in 0..len {
                        let mut sum = [0.; 3];
                        for j in 0..5 {
                            let rgb = pixels[start + (i + j).saturating_sub(2).min(len - 1) * step];
                            for c in 0..3 {
                                sum[c] += rgb[c] * 0.2;
                            }
                        }
                        dest[start + i * step] = sum;
                    }
                }
                std::mem::swap(&mut pixels, &mut dest);
            }
        }
        Self { w, h, pixels }
    }
    fn at(&self, u: f32, v: f32) -> [f32; 3] {
        let x = (u * self.w as f32 - 0.5).clamp(0., (self.w - 1) as f32);
        let y = (v * self.h as f32 - 0.5).clamp(0., (self.h - 1) as f32);
        let i = x as usize;
        let j = y as usize;
        let a = j * self.w;
        let b = (j + 1).min(self.h - 1) * self.w;
        let k = (i + 1).min(self.w - 1);
        let row = |base: usize| blend(self.pixels[base + i], self.pixels[base + k], x - i as f32);
        blend(row(a), row(b), y - j as f32)
    }
}
fn channels(v: u32) -> [f32; 3] {
    [
        (v & 255) as f32,
        ((v >> 8) & 255) as f32,
        ((v >> 16) & 255) as f32,
    ]
}
fn blend(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    std::array::from_fn(|i| a[i] + (b[i] - a[i]) * t)
}
fn edge(x: f32, y: f32, w: f32, h: f32, r: f32) -> (f32, f32, f32) {
    let dx = x - w * 0.5;
    let dy = y - h * 0.5;
    let a = dx.abs() - w * 0.5 + r;
    let b = dy.abs() - h * 0.5 + r;
    if a <= 0. || b <= 0. {
        return if a > b {
            (r - a, dx.signum(), 0.)
        } else {
            (r - b, 0., dy.signum())
        };
    }
    let n = (a * a + b * b).sqrt();
    (r - n, a / n * dx.signum(), b / n * dy.signum())
}
// Average subpixel coverage only in the narrow curved edge band. Straight
// edges sit on exact pixel boundaries. A small reconstruction filter keeps the
// highlight smooth when the tray straddles a high contrast wallpaper edge.
fn curve_coverage(distance: f32, nx: f32, ny: f32) -> f32 {
    if distance >= 1.25 {
        return 1.;
    }
    if distance <= -1.25 {
        return 0.;
    }
    if nx == 0. || ny == 0. {
        return (distance + 0.5).clamp(0., 1.);
    }
    let mut coverage = 0.;
    for dy in [-0.375, -0.125, 0.125, 0.375] {
        for dx in [-0.375, -0.125, 0.125, 0.375] {
            coverage += ((distance + dx * nx + dy * ny) * 0.86 + 0.5).clamp(0., 1.);
        }
    }
    coverage / 16.
}

fn upload_pixels(w: usize, h: usize, mut f: impl FnMut(f32, f32) -> ([f32; 3], f32)) -> Vec<u8> {
    let mut out = Vec::with_capacity(w * h * 4);
    for y in 0..h {
        for x in 0..w {
            let (rgb, a) = f(x as f32 + 0.5, y as f32 + 0.5);
            let alpha = a.clamp(0., 1.);
            for v in rgb {
                out.push((v.clamp(0., 255.) * alpha + 0.5) as u8)
            }
            out.push((alpha * 255. + 0.5) as u8);
        }
    }
    out
}
unsafe fn bitmap(
    rt: &ID2D1RenderTarget,
    w: usize,
    h: usize,
    pixels: Vec<u8>,
) -> Option<ID2D1Bitmap> {
    let props = D2D1_BITMAP_PROPERTIES {
        pixelFormat: D2D1_PIXEL_FORMAT {
            format: DXGI_FORMAT_B8G8R8A8_UNORM,
            alphaMode: D2D1_ALPHA_MODE_PREMULTIPLIED,
        },
        dpiX: 96.,
        dpiY: 96.,
    };
    rt.CreateBitmap(
        windows::Win32::Graphics::Direct2D::Common::D2D_SIZE_U {
            width: w as _,
            height: h as _,
        },
        Some(pixels.as_ptr().cast()),
        w as u32 * 4,
        &props,
    )
    .ok()
}
pub(super) unsafe fn plate(
    g: &D2dCanvas<'_>,
    field: &Field,
    w: f32,
    h: f32,
    p: &TrayPalette,
) -> bool {
    let key = (w as i32, h as i32, p.glow_1, p.glow_2);
    let bmp = BRUSH_CACHE.with(|cell| {
        let mut cache = cell.borrow_mut();
        cache.select_target(g.rt);
        if let Some((k, b)) = &cache.glass {
            if *k == key {
                return Some(b.clone());
            }
        }
        let a = channels(p.glow_1);
        let b = channels(p.glow_2);
        let scale = w / 372.;
        let hh = h / scale;
        let ww = w.min(558.) as usize;
        let ht = (ww as f32 * h / w).round() as usize;
        let texels_per_dip = ww as f32 / POPUP_W;
        let pixels = upload_pixels(ww, ht, |x, y| {
            let x = x * 372. / ww as f32;
            let y = y * hh / ht as f32;
            let (d, nx, ny) = edge(x, y, 372., hh, CARD_RADIUS);
            let coverage = curve_coverage(d * texels_per_dip, nx, ny);
            if coverage == 0. {
                return ([0.; 3], 0.);
            }
            let mut sx = x;
            let mut sy = y;
            let bend = (1. - d / 13.).clamp(0., 1.).powi(3) * 17.;
            sx -= nx * bend;
            sy -= ny * bend;
            // Second refraction at each raised control, using the same scene coordinates.
            let lens = if y < 92. {
                Some((14., 14., 344., 76., 19.))
            } else if (124. ..162.).contains(&y) {
                if x < 116. {
                    Some((14., 124., 98., 38., 19.))
                } else if x < 256. {
                    Some((120., 124., 132., 38., 19.))
                } else {
                    Some((260., 124., 98., 38., 19.))
                }
            } else {
                None
            };
            if let Some((l, t, bw, bh, r)) = lens {
                let (z, xx, yy) = edge(x - l, y - t, bw, bh, r);
                if z > 0. {
                    let f = 8. * (1. - z / 8.).max(0.).powi(2);
                    sx -= xx * f;
                    sy -= yy * f;
                }
            }
            let u = sx / 372.;
            let v = sy / hh;
            let scene = field.at(u, v);
            let light = |x: f32, y: f32| (1. - x * x - y * y).max(0.).powi(2);
            let first = light((u - 0.03) * 1.42, (v - 0.02) * 2.28);
            let last = light((u - 1.) * 1.65, (v - 0.84) * 2.2);
            let lum = scene[0] * 0.072 + scene[1] * 0.715 + scene[2] * 0.213;
            let gain = 0.8 / (1. + lum * 0.009);
            let spec = (nx * 0.62 + ny * 0.78).abs().powi(4);
            let d = d.max(0.);
            let rim = (1. - d / 1.65).max(0.) * (0.095 + 0.42 * spec)
                + (1. - d / 6.).max(0.).powi(3) * 0.09 * spec;
            let rgb = std::array::from_fn(|i| {
                let fog = [17., 12., 10.][i] + (lum + 1.42 * (scene[i] - lum)) * gain;
                let tint = a[i] * (0.025 + 0.24 * first) + b[i] * (0.025 + 0.20 * last);
                let base = (fog + tint).max(0.);
                let mapped = base / (1. + base / 192.);
                mapped + (250. - mapped) * rim
            });
            (rgb, coverage * SCENE_PLATE_ALPHA)
        });
        let bmp = bitmap(g.rt, ww, ht, pixels)?;
        cache.glass = Some((key, bmp.clone()));
        Some(bmp)
    });
    if let Some(b) = bmp {
        let dest = D2D_RECT_F {
            left: 0.,
            top: 0.,
            right: w,
            bottom: h,
        };
        g.rt.DrawBitmap(
            &b,
            Some(&dest),
            1.,
            D2D1_BITMAP_INTERPOLATION_MODE_LINEAR,
            None,
        );
        true
    } else {
        false
    }
}

pub(super) unsafe fn polish(g: &D2dCanvas<'_>, x: f32, y: f32, w: f32, h: f32, r: f32) {
    let key = (w.round() as usize, h.round() as usize, r.round() as usize);
    let (a, b, c) = key;
    let bmp = BRUSH_CACHE.with(|cell| {
        let mut cache = cell.borrow_mut();
        cache.select_target(g.rt);
        if let Some(b) = cache.lenses.get(&key) {
            return Some(b.clone());
        }
        let pixels = upload_pixels(a, b, |xx, yy| {
            let (d, nx, ny) = edge(xx, yy, a as f32, b as f32, c as f32);
            let light = (nx * 0.72 + ny * 0.694).abs().powi(6);
            let rim = (1. - d / 1.3).max(0.) * (0.065 + 0.49 * light);
            let haze = (1. - d / 5.).max(0.).powi(2) * light * 0.13;
            ([255.; 3], (rim + haze) * (d + 0.5).clamp(0., 1.))
        });
        let img = bitmap(g.rt, a, b, pixels)?;
        if cache.lenses.len() > 40 {
            cache.lenses.clear()
        }
        cache.lenses.insert(key, img.clone());
        Some(img)
    });
    if let Some(b) = bmp {
        let rect = D2D_RECT_F {
            left: x,
            top: y,
            right: x + w,
            bottom: y + h,
        };
        g.rt.DrawBitmap(
            &b,
            Some(&rect),
            1.,
            D2D1_BITMAP_INTERPOLATION_MODE_LINEAR,
            None,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frosted_lens_capture_stays_small_and_translucent() {
        for (width, height) in [(372, 544), (558, 816), (744, 1088)] {
            assert_eq!(Field::sample_size(width, height), (108, 157));
        }
        let (w, h) = Field::sample_size(372, 544);
        assert!(w * h < 124 * 181);
        let pixel = upload_pixels(1, 1, |_, _| ([80.; 3], SCENE_PLATE_ALPHA));
        assert_eq!(pixel[3], 247);
        assert!(pixel[3] < 255);
    }
}