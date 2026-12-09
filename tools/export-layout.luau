-- Run in Roblox Studio's command bar (or via MCP execute_luau) to export StarterGui.RhythmWork
-- into the compact JSON that src/ui/gui.ts renders. Returns the JSON string.
local HttpService = game:GetService("HttpService")
local function r(x) return math.floor(x * 10000 + 0.5) / 10000 end
local function ud(u) return { r(u.X.Scale), r(u.X.Offset), r(u.Y.Scale), r(u.Y.Offset) } end
local function rgb(c) return { math.floor(c.R * 255 + 0.5), math.floor(c.G * 255 + 0.5), math.floor(c.B * 255 + 0.5) } end
local function attrs(inst)
	local a, any = {}, false
	for k, v in inst:GetAttributes() do
		any = true
		if typeof(v) == "Vector2" then a[k] = { r(v.X), r(v.Y) }
		elseif typeof(v) == "Color3" then a[k] = rgb(v)
		else a[k] = v end
	end
	return any and a or nil
end
local function node(inst)
	local o = { n = inst.Name, c = inst.ClassName }
	o.at = attrs(inst)
	if inst:IsA("GuiObject") then
		o.pos, o.sz = ud(inst.Position), ud(inst.Size)
		o.ap = { r(inst.AnchorPoint.X), r(inst.AnchorPoint.Y) }
		o.bg, o.bt = rgb(inst.BackgroundColor3), r(inst.BackgroundTransparency)
		if inst.Rotation ~= 0 then o.rot = r(inst.Rotation) end
		if not inst.Visible then o.vis = false end
		if inst.ZIndex ~= 1 then o.z = inst.ZIndex end
		if inst.LayoutOrder ~= 0 then o.lo = inst.LayoutOrder end
		if inst.ClipsDescendants then o.cd = true end
		if inst:IsA("TextLabel") or inst:IsA("TextButton") then
			o.t, o.tc, o.tt = inst.Text, rgb(inst.TextColor3), r(inst.TextTransparency)
			o.f, o.ts, o.sc = inst.Font.Name, inst.TextSize, inst.TextScaled or nil
			o.xa, o.ya, o.wr = inst.TextXAlignment.Name, inst.TextYAlignment.Name, inst.TextWrapped or nil
			if inst.RichText then o.rt = true end
			if inst.TextStrokeTransparency < 1 then o.tst, o.tsc = r(inst.TextStrokeTransparency), rgb(inst.TextStrokeColor3) end
		end
	elseif inst:IsA("UICorner") then o.cr = ud(UDim2.new(inst.CornerRadius, inst.CornerRadius))
	elseif inst:IsA("UIStroke") then
		o.col, o.th, o.tr, o.mode = rgb(inst.Color), r(inst.Thickness), r(inst.Transparency), inst.ApplyStrokeMode.Name
		if not inst.Enabled then o.off = true end
	elseif inst:IsA("UIGradient") then
		o.ck, o.tk, o.rot = {}, {}, r(inst.Rotation)
		for _, k in inst.Color.Keypoints do table.insert(o.ck, { r(k.Time), rgb(k.Value) }) end
		for _, k in inst.Transparency.Keypoints do table.insert(o.tk, { r(k.Time), r(k.Value) }) end
	elseif inst:IsA("UIPadding") then
		o.p = { r(inst.PaddingTop.Scale), inst.PaddingTop.Offset, r(inst.PaddingRight.Scale), inst.PaddingRight.Offset,
			r(inst.PaddingBottom.Scale), inst.PaddingBottom.Offset, r(inst.PaddingLeft.Scale), inst.PaddingLeft.Offset }
	elseif inst:IsA("UIListLayout") then
		o.dir, o.pad = inst.FillDirection.Name, { r(inst.Padding.Scale), inst.Padding.Offset }
		o.ha, o.va = inst.HorizontalAlignment.Name, inst.VerticalAlignment.Name
	elseif inst:IsA("UIScale") then o.s = r(inst.Scale)
	elseif inst:IsA("UIAspectRatioConstraint") then
		o.ar, o.aty, o.dax = r(inst.AspectRatio), inst.AspectType.Name, inst.DominantAxis.Name
	elseif inst:IsA("UITextSizeConstraint") then o.mn, o.mx = inst.MinTextSize, inst.MaxTextSize
	elseif inst:IsA("UISizeConstraint") then o.min, o.max = { inst.MinSize.X, inst.MinSize.Y }, { math.min(inst.MaxSize.X, 1e7), math.min(inst.MaxSize.Y, 1e7) }
	elseif inst:IsA("ScreenGui") then o.ign = inst.IgnoreGuiInset
	end
	local kids = inst:GetChildren()
	if #kids > 0 then
		o.k = {}
		for _, ch in kids do table.insert(o.k, node(ch)) end
	end
	return o
end
return HttpService:JSONEncode(node(game.StarterGui.RhythmWork))
