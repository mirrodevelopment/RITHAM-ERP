<#
.SYNOPSIS
    Idempotent development data seeder for Ritham ERP (http://localhost:8080).
.DESCRIPTION
    Seeds 24 stage workers (2 active workers per stage across all 12 stages),
    10 new customers (each with 2 to 5 orders = 36 orders total), measurements,
    payments, and balanced stage + worker assignments via the live REST API.
    Keeps existing baseline records intact and refuses non-local hosts by default.
#>
param(
    [string]$BaseUrl = 'http://localhost:8080',
    [string]$AdminUsername = 'admin',
    [string]$AdminPassword = 'Admin@123',
    [switch]$AllowNonLocal
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Safety guard: prevent accidental seeding against non-local/production hosts
$uri = [System.Uri]$BaseUrl
if (-not $AllowNonLocal -and $uri.Host -notin @('localhost', '127.0.0.1', '::1')) {
    throw "Refusing to seed non-local host '$($uri.Host)'. Pass -AllowNonLocal only if intentional."
}

$NormalizedBaseUrl = $BaseUrl.TrimEnd('/')

function Invoke-Api {
    param(
        [string]$Method,
        [string]$Path,
        [hashtable]$Headers = @{},
        [object]$Body = $null
    )
    $url = "$NormalizedBaseUrl$Path"
    $params = @{
        Uri         = $url
        Method      = $Method
        Headers     = $Headers
        ContentType = 'application/json; charset=utf-8'
    }
    if ($null -ne $Body) {
        $json = $Body | ConvertTo-Json -Depth 8 -Compress
        $params['Body'] = [System.Text.Encoding]::UTF8.GetBytes($json)
    }
    try {
        $resp = Invoke-RestMethod @params
        if ($null -ne $resp -and $resp.PSObject.Properties.Name -contains 'data') {
            return $resp.data
        }
        return $resp
    } catch {
        $errBody = ''
        if ($_.Exception.Response) {
            try {
                $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
                $errBody = $reader.ReadToEnd()
                $reader.Dispose()
            } catch {}
        }
        throw "API $Method $Path failed: $($_.Exception.Message) $errBody"
    }
}

# ── 1. Health check & Admin Login ────────────────────────────────────────────
Write-Host "Checking server health at $NormalizedBaseUrl/actuator/health ..."
$health = Invoke-RestMethod -Uri "$NormalizedBaseUrl/actuator/health" -Method Get
if ($health.status -ne 'UP') {
    throw "Server health is not UP (got '$($health.status)')"
}

Write-Host "Authenticating as $AdminUsername ..."
$loginData = Invoke-Api -Method 'Post' -Path '/api/auth/login' -Body @{
    username = $AdminUsername
    password = $AdminPassword
}
$token = $loginData.accessToken
if (-not $token) { throw 'Failed to retrieve accessToken from /api/auth/login' }
$authHeaders = @{ Authorization = "Bearer $token" }

# ── 2. Discover Branch, Role, Department & Stages ────────────────────────────
$branches = @(Invoke-Api -Method 'Get' -Path '/api/branches?activeOnly=true' -Headers $authHeaders)
if ($branches.Count -eq 0) {
    $branches = @(Invoke-Api -Method 'Get' -Path '/api/branches?activeOnly=false' -Headers $authHeaders)
}
if ($branches.Count -eq 0) { throw 'No branch found in database. Create at least one branch first.' }
$branchId = [long]$branches[0].id
$branchName = $branches[0].name

$roles = @(Invoke-Api -Method 'Get' -Path '/api/employees/roles' -Headers $authHeaders)
$prodRole = $roles | Where-Object { $_.name -eq 'ROLE_PRODUCTION_EMPLOYEE' } | Select-Object -First 1
if (-not $prodRole) { throw 'ROLE_PRODUCTION_EMPLOYEE not found' }
$prodRoleId = [long]$prodRole.id

$departments = @(Invoke-Api -Method 'Get' -Path '/api/employees/departments' -Headers $authHeaders)
$prodDept = $departments | Where-Object { $_.name -eq 'Production' } | Select-Object -First 1
$prodDeptId = if ($prodDept) { [long]$prodDept.id } else { $null }

$stages = @(Invoke-Api -Method 'Get' -Path '/api/production-stages?activeOnly=true' -Headers $authHeaders)
if ($stages.Count -eq 0) { throw 'No active production stages configured' }

Write-Host "Target Branch: [$branchId] $branchName | Active Stages: $($stages.Count)"

# ── 3. Seed 24 Workers (2 per stage across all 12 stages) ────────────────────
$workerSpecs = @(
    @{ stage = 'DESIGNING';         fullName = 'Kavitha Designer';       mobile = '9810000101'; email = 'kavitha.design@ritham.local';    joinDaysAgo = 90 },
    @{ stage = 'DESIGNING';         fullName = 'Arun Patternist';        mobile = '9810000102'; email = 'arun.pattern@ritham.local';      joinDaysAgo = 75 },
    @{ stage = 'LINING';            fullName = 'Meena Lining';           mobile = '9810000103'; email = 'meena.lining@ritham.local';      joinDaysAgo = 85 },
    @{ stage = 'LINING';            fullName = 'Suresh Lining';          mobile = '9810000104'; email = 'suresh.lining@ritham.local';     joinDaysAgo = 60 },
    @{ stage = 'HAND_MACHINE_WORK'; fullName = 'Deepa Aari Artist';      mobile = '9810000105'; email = 'deepa.aari@ritham.local';        joinDaysAgo = 95 },
    @{ stage = 'HAND_MACHINE_WORK'; fullName = 'Ramesh Embroidery';      mobile = '9810000106'; email = 'ramesh.emb@ritham.local';        joinDaysAgo = 70 },
    @{ stage = 'INITIAL_IRONING';   fullName = 'Selvi Steam Press';      mobile = '9810000107'; email = 'selvi.press@ritham.local';       joinDaysAgo = 80 },
    @{ stage = 'INITIAL_IRONING';   fullName = 'Mani Ironing';           mobile = '9810000108'; email = 'mani.iron@ritham.local';         joinDaysAgo = 55 },
    @{ stage = 'CUTTING';           fullName = 'Bala Master Cutter';     mobile = '9810000109'; email = 'bala.cutter@ritham.local';       joinDaysAgo = 110 },
    @{ stage = 'CUTTING';           fullName = 'Lakshmi Cutter';         mobile = '9810000110'; email = 'lakshmi.cutter@ritham.local';    joinDaysAgo = 68 },
    @{ stage = 'STRETCHING';        fullName = 'Nithya Fitting';         mobile = '9810000111'; email = 'nithya.stretch@ritham.local';    joinDaysAgo = 62 },
    @{ stage = 'STRETCHING';        fullName = 'Karthik Stretch';        mobile = '9810000112'; email = 'karthik.stretch@ritham.local';   joinDaysAgo = 50 },
    @{ stage = 'STITCHING';         fullName = 'Saranya Tailor';         mobile = '9810000113'; email = 'saranya.tailor@ritham.local';    joinDaysAgo = 120 },
    @{ stage = 'STITCHING';         fullName = 'Murugan Tailor';         mobile = '9810000114'; email = 'murugan.tailor@ritham.local';    joinDaysAgo = 100 },
    @{ stage = 'HEMMING';           fullName = 'Valli Finishing';        mobile = '9810000115'; email = 'valli.hemming@ritham.local';     joinDaysAgo = 64 },
    @{ stage = 'HEMMING';           fullName = 'Dinesh Hemming';         mobile = '9810000116'; email = 'dinesh.hemming@ritham.local';    joinDaysAgo = 48 },
    @{ stage = 'FINAL_IRONING';     fullName = 'Radha Final Press';      mobile = '9810000117'; email = 'radha.finalpress@ritham.local';  joinDaysAgo = 58 },
    @{ stage = 'FINAL_IRONING';     fullName = 'Prakash Press';          mobile = '9810000118'; email = 'prakash.press@ritham.local';     joinDaysAgo = 45 },
    @{ stage = 'QUALITY_CHECK';     fullName = 'Anitha QC Lead';         mobile = '9810000119'; email = 'anitha.qc@ritham.local';         joinDaysAgo = 92 },
    @{ stage = 'QUALITY_CHECK';     fullName = 'Vignesh Inspector';      mobile = '9810000120'; email = 'vignesh.qc@ritham.local';        joinDaysAgo = 52 },
    @{ stage = 'READY_TO_DELIVERY'; fullName = 'Pooja Packaging';        mobile = '9810000121'; email = 'pooja.pack@ritham.local';        joinDaysAgo = 44 },
    @{ stage = 'READY_TO_DELIVERY'; fullName = 'Senthil Dispatch';       mobile = '9810000122'; email = 'senthil.dispatch@ritham.local';  joinDaysAgo = 40 },
    @{ stage = 'DELIVERY';          fullName = 'Harish Delivery';        mobile = '9810000123'; email = 'harish.delivery@ritham.local';   joinDaysAgo = 66 },
    @{ stage = 'DELIVERY';          fullName = 'Gowri Handover';         mobile = '9810000124'; email = 'gowri.delivery@ritham.local';    joinDaysAgo = 35 }
)

$empPage = Invoke-Api -Method 'Get' -Path '/api/employees?size=200' -Headers $authHeaders
$existingEmployeesByMobile = @{}
if ($null -ne $empPage -and $empPage.content) {
    foreach ($e in @($empPage.content)) {
        if ($null -ne $e -and $e.mobileNumber) { $existingEmployeesByMobile[$e.mobileNumber] = $e }
    }
}

$stageWorkers = @{}
$workersCreated = 0
$workersSkipped = 0

foreach ($spec in $workerSpecs) {
    $empObj = $null
    if ($existingEmployeesByMobile.ContainsKey($spec.mobile)) {
        $empObj = $existingEmployeesByMobile[$spec.mobile]
        $workersSkipped++
    } else {
        $payload = @{
            fullName     = $spec.fullName
            mobileNumber = $spec.mobile
            email        = $spec.email
            password     = 'Worker@123'
            roleId       = $prodRoleId
            departmentId = $prodDeptId
            branchId     = $branchId
            stage        = $spec.stage
            advance      = 0
            joiningDate  = (Get-Date).AddDays(-$spec.joinDaysAgo).ToString('yyyy-MM-dd')
        }
        $empObj = Invoke-Api -Method 'Post' -Path '/api/employees' -Headers $authHeaders -Body $payload
        $existingEmployeesByMobile[$spec.mobile] = $empObj
        $workersCreated++
    }
    if (-not $stageWorkers.ContainsKey($spec.stage)) {
        $stageWorkers[$spec.stage] = @()
    }
    $stageWorkers[$spec.stage] += $empObj
}

Write-Host "Workers: created=$workersCreated, reused/skipped=$workersSkipped"

# ── 4. Helper for Realistic Garment Measurements (canonical UI keys) ─────────
function Get-GarmentMeasurementSet {
    param(
        [string[]]$GarmentTypes,
        [int]$VariantIdx
    )
    $bust = 34 + ($VariantIdx % 5) * 2
    $hip  = $bust + 3
    $len  = 14 + ($VariantIdx % 3) * 0.5
    $topLen = 40 + ($VariantIdx % 4)

    $blouseMap = [ordered]@{
        'LTH'    = "$len"
        'SHO'    = "$(14 + ($VariantIdx % 3) * 0.5)"
        'H.S.'   = '6.5'
        'H.L.'   = "$(9 + ($VariantIdx % 4))"
        'H.LO'   = '11'
        'AK'     = "$(15 + ($VariantIdx % 3) * 0.5)"
        'AM'     = '12'
        'BN'     = "$(8.5 + ($VariantIdx % 3) * 0.5)"
        'FN'     = "$(6 + ($VariantIdx % 3) * 0.5)"
        'DP-1'   = '9.5'
        'DP-2'   = '11'
        'B-1'    = "$($bust - 2)"
        'B-2'    = "$bust"
        'B-3'    = "$($bust - 6)"
        'F.HOOK' = if ($VariantIdx % 2 -eq 0) { 'Yes' } else { 'No' }
        'B.HOOK' = if ($VariantIdx % 2 -eq 1) { 'Hook & Knot' } else { 'No' }
        'LINING' = if ($VariantIdx % 2 -eq 0) { 'Pure Cotton' } else { 'Heavy Crepe' }
        'AV.'    = if ($VariantIdx % 3 -eq 0) { 'Maggam & Beads Border' } else { 'Piping Finish' }
        'SARI'   = 'Falls & Pico'
    }

    $chudiMap = [ordered]@{
        'F.N.'  = '6'
        'B.N.'  = '7'
        'H.B.'  = "$($bust - 1.5)"
        'L'     = "$topLen"
        'S.S.'  = '18'
        'S.L.'  = "$(14 + ($VariantIdx % 4))"
        'S.LO'  = '10.5'
        'AM'    = '13'
        'B'     = "$bust"
        'H'     = "$hip"
        'T.S.'  = '21'
        'P.L.'  = '38'
        'S.'    = '24'
        'L.'    = '12'
        'S.CUT' = if ($VariantIdx % 2 -eq 0) { 'Cut' } else { 'Straight' }
        'LNG'   = 'Full'
        'SHALL' = 'Matching'
        'B.D.'  = switch ($VariantIdx % 3) { 0 { 'Palazzo' } 1 { 'Chudi Pant' } default { 'Pleated Skirt' } }
    }

    $result = [ordered]@{}
    foreach ($g in $GarmentTypes) {
        if ($g -eq 'BLOUSE') {
            $result[$g] = $blouseMap
        } else {
            $result[$g] = $chudiMap
        }
    }
    return $result
}

# ── 5. Define 10 Customers & Their 36 Stage-Assigned Orders (2 to 5 each) ────
$customerPlans = @(
    @{
        name = 'Aishwarya Krishnan'; mobile = '9820000001'
        orders = @(
            @{ stage = 'DESIGNING';     garments = @('BLOUSE', 'HALF_SAREE'); lining = 'Full Cotton';   total = 3200; advance = 1500; discount = 0;   mode = 'UPI';  daysOut = 10 },
            @{ stage = 'CUTTING';       garments = @('CHUDI');                lining = 'Half Cotton';   total = 1400; advance = 500;  discount = 0;   mode = 'CASH'; daysOut = 7 },
            @{ stage = 'STITCHING';     garments = @('BLOUSE');               lining = 'Pure Cotton';   total = 1100; advance = 600;  discount = 0;   mode = 'UPI';  daysOut = 4 },
            @{ stage = 'QUALITY_CHECK'; garments = @('FROCK');                lining = 'Soft Silk';     total = 2400; advance = 1200; discount = 100; mode = 'CARD'; daysOut = 2 },
            @{ stage = 'DELIVERY';      garments = @('BLOUSE');               lining = 'Pure Cotton';   total = 950;  advance = 400;  discount = 0;   mode = 'CASH'; daysOut = -1 }
        )
    },
    @{
        name = 'Bhavani Sundaram'; mobile = '9820000002'
        orders = @(
            @{ stage = 'LINING';            garments = @('HALF_SAREE');     lining = 'Silk Satin';    total = 2800; advance = 1000; discount = 0;   mode = 'UPI';  daysOut = 9 },
            @{ stage = 'STRETCHING';        garments = @('BLOUSE');         lining = 'Pure Cotton';   total = 1250; advance = 500;  discount = 0;   mode = 'CASH'; daysOut = 6 },
            @{ stage = 'FINAL_IRONING';     garments = @('CHUDI', 'FROCK'); lining = 'Full Cotton';   total = 2900; advance = 1500; discount = 100; mode = 'CARD'; daysOut = 3 },
            @{ stage = 'READY_TO_DELIVERY'; garments = @('BLOUSE');         lining = 'Crepe';         total = 900;  advance = 900;  discount = 0;   mode = 'UPI';  daysOut = 0 }
        )
    },
    @{
        name = 'Chitra Natarajan'; mobile = '9820000003'
        orders = @(
            @{ stage = 'HAND_MACHINE_WORK'; garments = @('BLOUSE');         lining = 'Heavy Silk';    total = 3600; advance = 1800; discount = 0;   mode = 'UPI';  daysOut = 11 },
            @{ stage = 'HEMMING';           garments = @('CHUDI');          lining = 'Pure Cotton';   total = 1350; advance = 600;  discount = 50;  mode = 'CASH'; daysOut = 4 },
            @{ stage = 'DESIGNING';         garments = @('HALF_SAREE');     lining = 'Full Lining';   total = 2750; advance = 1000; discount = 0;   mode = 'CARD'; daysOut = 12 }
        )
    },
    @{
        name = 'Divya Venkatesh'; mobile = '9820000004'
        orders = @(
            @{ stage = 'INITIAL_IRONING'; garments = @('FROCK');            lining = 'Soft Net';      total = 2100; advance = 0;    discount = 0;   mode = 'CASH'; daysOut = 8 },
            @{ stage = 'CUTTING';         garments = @('BLOUSE');           lining = 'Pure Cotton';   total = 1050; advance = 500;  discount = 0;   mode = 'UPI';  daysOut = 6 }
        )
    },
    @{
        name = 'Eswari Balasubramanian'; mobile = '9820000005'
        orders = @(
            @{ stage = 'LINING';            garments = @('CHUDI');          lining = 'Full Cotton';   total = 1500; advance = 500;  discount = 0;   mode = 'CASH'; daysOut = 8 },
            @{ stage = 'HAND_MACHINE_WORK'; garments = @('BLOUSE');         lining = 'Pure Silk';     total = 4200; advance = 2000; discount = 200; mode = 'UPI';  daysOut = 13 },
            @{ stage = 'STITCHING';         garments = @('HALF_SAREE');     lining = 'Silk Cotton';   total = 2600; advance = 1300; discount = 0;   mode = 'CARD'; daysOut = 5 },
            @{ stage = 'READY_TO_DELIVERY'; garments = @('FROCK');          lining = 'Satin';         total = 2200; advance = 1100; discount = 0;   mode = 'UPI';  daysOut = 1 },
            @{ stage = 'DELIVERY';          garments = @('CHUDI');          lining = 'Pure Cotton';   total = 1450; advance = 500;  discount = 50;  mode = 'CASH'; daysOut = -2 }
        )
    },
    @{
        name = 'Gayathri Subramanian'; mobile = '9820000006'
        orders = @(
            @{ stage = 'INITIAL_IRONING'; garments = @('BLOUSE');           lining = 'Pure Cotton';   total = 980;  advance = 400;  discount = 0;   mode = 'CASH'; daysOut = 7 },
            @{ stage = 'STRETCHING';      garments = @('BLOUSE', 'HALF_SAREE'); lining = 'Full Cotton'; total = 3400; advance = 1500; discount = 0; mode = 'UPI';  daysOut = 5 },
            @{ stage = 'HEMMING';         garments = @('FROCK');            lining = 'Crepe';         total = 1850; advance = 900;  discount = 0;   mode = 'CARD'; daysOut = 3 },
            @{ stage = 'QUALITY_CHECK';   garments = @('CHUDI');            lining = 'Pure Cotton';   total = 1600; advance = 800;  discount = 0;   mode = 'UPI';  daysOut = 2 }
        )
    },
    @{
        name = 'Hemalatha Rajendran'; mobile = '9820000007'
        orders = @(
            @{ stage = 'FINAL_IRONING'; garments = @('BLOUSE');             lining = 'Pure Cotton';   total = 1150; advance = 1150; discount = 0;   mode = 'UPI';  daysOut = 2 },
            @{ stage = 'DESIGNING';     garments = @('FROCK');              lining = 'Net & Satin';   total = 2300; advance = 800;  discount = 0;   mode = 'CASH'; daysOut = 14 },
            @{ stage = 'CUTTING';       garments = @('HALF_SAREE');         lining = 'Silk Lining';   total = 2950; advance = 1000; discount = 150; mode = 'CARD'; daysOut = 8 }
        )
    },
    @{
        name = 'Indira Shanmugam'; mobile = '9820000008'
        orders = @(
            @{ stage = 'HAND_MACHINE_WORK'; garments = @('BLOUSE');         lining = 'Silk Cotton';   total = 3100; advance = 1500; discount = 0;   mode = 'UPI';  daysOut = 10 },
            @{ stage = 'STITCHING';         garments = @('CHUDI');          lining = 'Full Cotton';   total = 1550; advance = 750;  discount = 0;   mode = 'CASH'; daysOut = 4 }
        )
    },
    @{
        name = 'Janani Murugesan'; mobile = '9820000009'
        orders = @(
            @{ stage = 'LINING';            garments = @('BLOUSE');         lining = 'Pure Cotton';   total = 880;  advance = 0;    discount = 0;   mode = 'CASH'; daysOut = 9 },
            @{ stage = 'STRETCHING';        garments = @('CHUDI');          lining = 'Half Cotton';   total = 1320; advance = 600;  discount = 0;   mode = 'UPI';  daysOut = 6 },
            @{ stage = 'FINAL_IRONING';     garments = @('HALF_SAREE');     lining = 'Full Cotton';   total = 2650; advance = 1300; discount = 0;   mode = 'CARD'; daysOut = 2 },
            @{ stage = 'READY_TO_DELIVERY'; garments = @('CHUDI', 'FROCK'); lining = 'Soft Cotton';   total = 3150; advance = 2000; discount = 150; mode = 'UPI';  daysOut = 1 }
        )
    },
    @{
        name = 'Kalpana Arumugam'; mobile = '9820000010'
        orders = @(
            @{ stage = 'INITIAL_IRONING'; garments = @('HALF_SAREE');       lining = 'Full Silk';     total = 2850; advance = 1000; discount = 0;   mode = 'UPI';  daysOut = 7 },
            @{ stage = 'HEMMING';         garments = @('BLOUSE');           lining = 'Pure Cotton';   total = 1020; advance = 500;  discount = 0;   mode = 'CASH'; daysOut = 3 },
            @{ stage = 'QUALITY_CHECK';   garments = @('BLOUSE');           lining = 'Silk Cotton';   total = 1480; advance = 700;  discount = 0;   mode = 'CARD'; daysOut = 1 },
            @{ stage = 'DELIVERY';        garments = @('FROCK');            lining = 'Satin';         total = 1950; advance = 950;  discount = 0;   mode = 'UPI';  daysOut = -1 }
        )
    }
)

# ── 6. Seed Customers, Orders, Measurements & Stage Assignments ──────────────
$custPage = Invoke-Api -Method 'Get' -Path '/api/customers?size=200' -Headers $authHeaders
$existingCustomerMobiles = @{}
if ($null -ne $custPage -and $custPage.content) {
    foreach ($c in @($custPage.content)) {
        if ($null -ne $c -and $c.customerMobile) { $existingCustomerMobiles[$c.customerMobile] = $true }
    }
}

$stageOrderSeq = @{}
foreach ($s in $stages) { $stageOrderSeq[$s.stageKey] = 0 }

$customersCreated = 0
$customersSkipped = 0
$ordersCreated = 0
$ordersSkipped = 0
$variantCounter = 0

for ($cIdx = 0; $cIdx -lt $customerPlans.Count; $cIdx++) {
    $custPlan = $customerPlans[$cIdx]
    $mobile = $custPlan.mobile
    $custName = $custPlan.name

    if ($existingCustomerMobiles.ContainsKey($mobile)) {
        $customersSkipped++
    } else {
        Invoke-Api -Method 'Post' -Path '/api/customers' -Headers $authHeaders -Body @{
            customerName   = $custName
            customerMobile = $mobile
        } | Out-Null
        $existingCustomerMobiles[$mobile] = $true
        $customersCreated++
    }

    # Check existing orders for this customer to stay strictly idempotent
    $existingCustOrdersPage = Invoke-Api -Method 'Get' -Path "/api/orders?search=$mobile&size=100" -Headers $authHeaders
    $existingCustOrders = @($existingCustOrdersPage.content | Where-Object { $_.customerMobile -eq $mobile })

    # Pre-advance the per-stage round-robin counter for orders already existing in prior runs
    foreach ($existingOrd in $existingCustOrders) {
        $stKey = if ($existingOrd.status -eq 'DELIVERED') { 'DELIVERY' } else { $existingOrd.status }
        if ($stageOrderSeq.ContainsKey($stKey)) {
            $stageOrderSeq[$stKey]++
        }
    }

    $targetCount = $custPlan.orders.Count
    $alreadyCount = $existingCustOrders.Count
    if ($alreadyCount -ge $targetCount) {
        $ordersSkipped += $alreadyCount
        continue
    }

    for ($oIdx = $alreadyCount; $oIdx -lt $targetCount; $oIdx++) {
        $ordSpec = $custPlan.orders[$oIdx]
        $targetStage = $ordSpec.stage
        $variantCounter++

        # Determine which of the stage's 2 workers receives this order (balanced across all 24 workers)
        $seqInStage = $stageOrderSeq[$targetStage]
        $stageIndex = 0
        for ($si = 0; $si -lt $stages.Count; $si++) {
            if ($stages[$si].stageKey -eq $targetStage) { $stageIndex = $si; break }
        }
        $workersForStage = @($stageWorkers[$targetStage])
        if ($workersForStage.Count -eq 0) {
            throw "No workers found for stage '$targetStage'"
        }
        if ($seqInStage -eq 0) {
            $workerIdx = 0
        } elseif ($seqInStage -eq 1) {
            $workerIdx = if ($workersForStage.Count -gt 1) { 1 } else { 0 }
        } else {
            $workerIdx = ($seqInStage + ($stageIndex % 2)) % $workersForStage.Count
        }
        $assignedWorker = $workersForStage[$workerIdx]
        $stageOrderSeq[$targetStage] = $seqInStage + 1

        $measurementsMap = Get-GarmentMeasurementSet -GarmentTypes $ordSpec.garments -VariantIdx ($variantCounter + $cIdx + $oIdx)
        $deliveryIso = (Get-Date).AddDays($ordSpec.daysOut).ToString('yyyy-MM-ddTHH:mm:ss')

        $createOrderBody = @{
            customerMobile      = $mobile
            deliveryDate        = $deliveryIso
            totalAmount         = [decimal]$ordSpec.total
            advanceAmount       = [decimal]$ordSpec.advance
            discountAmount      = [decimal]$ordSpec.discount
            paymentMode         = $ordSpec.mode
            garmentTypes        = @($ordSpec.garments)
            garmentMeasurements = $measurementsMap
            lining              = $ordSpec.lining
            branchId            = $branchId
        }

        $createdOrder = Invoke-Api -Method 'Post' -Path '/api/orders' -Headers $authHeaders -Body $createOrderBody

        if ($targetStage -eq 'DELIVERY') {
            # Valid ERP transition: PENDING -> READY_TO_DELIVERY -> DELIVERED
            Invoke-Api -Method 'Put' -Path "/api/orders/$($createdOrder.id)/status" -Headers $authHeaders -Body @{
                status               = 'READY_TO_DELIVERY'
                assignedEmployeeId   = [long]$assignedWorker.id
                assignedEmployeeName = $assignedWorker.fullName
            } | Out-Null

            $remaining = [decimal]$ordSpec.total - [decimal]$ordSpec.discount - [decimal]$ordSpec.advance
            if ($remaining -lt 0) { $remaining = [decimal]0 }

            $deliverBody = @{
                status               = 'DELIVERED'
                assignedEmployeeId   = [long]$assignedWorker.id
                assignedEmployeeName = $assignedWorker.fullName
                receiverName         = $custName
                paymentMode          = $ordSpec.mode
            }
            if ($remaining -gt 0) {
                $deliverBody['finalPayment'] = $remaining
            }
            Invoke-Api -Method 'Put' -Path "/api/orders/$($createdOrder.id)/status" -Headers $authHeaders -Body $deliverBody | Out-Null
        } else {
            Invoke-Api -Method 'Put' -Path "/api/orders/$($createdOrder.id)/status" -Headers $authHeaders -Body @{
                status               = $targetStage
                assignedEmployeeId   = [long]$assignedWorker.id
                assignedEmployeeName = $assignedWorker.fullName
            } | Out-Null
        }

        $ordersCreated++
    }
}

Write-Host "Customers: created=$customersCreated, reused/skipped=$customersSkipped"
Write-Host "Orders:    created=$ordersCreated, skipped=$ordersSkipped"

# ── 7. Final Live Verification Summary ───────────────────────────────────────
function Get-OptionalProp {
    param([object]$Obj, [string]$Name, $Default = $null)
    if ($null -eq $Obj) { return $Default }
    $prop = $Obj.PSObject.Properties[$Name]
    if ($null -ne $prop) { return $prop.Value }
    return $Default
}

$allCusts = Invoke-Api -Method 'Get' -Path '/api/customers?size=200' -Headers $authHeaders
$allEmps  = Invoke-Api -Method 'Get' -Path '/api/employees?size=200' -Headers $authHeaders
$allOrds  = Invoke-Api -Method 'Get' -Path '/api/orders?size=500' -Headers $authHeaders

Write-Host "`n=== DATABASE TOTALS AFTER SEEDING ==="
Write-Host "Total Customers : $($allCusts.totalElements)"
Write-Host "Total Employees : $($allEmps.totalElements)"
Write-Host "Total Orders    : $($allOrds.totalElements)"

Write-Host "`n--- Orders & Workers per Stage ---"
foreach ($s in $stages) {
    $sKey = $s.stageKey
    $wCount = @($allEmps.content | Where-Object {
        (Get-OptionalProp $_ 'stage') -eq $sKey -and (Get-OptionalProp $_ 'isActive' $true) -ne $false
    }).Count
    $oCount = if ($sKey -eq 'DELIVERY') {
        @($allOrds.content | Where-Object { (Get-OptionalProp $_ 'status') -in @('DELIVERY', 'DELIVERED') }).Count
    } else {
        @($allOrds.content | Where-Object { (Get-OptionalProp $_ 'status') -eq $sKey }).Count
    }
    Write-Host ("  {0,-20} | Workers: {1,2} | Orders: {2,2}" -f $sKey, $wCount, $oCount)
}

Write-Host "`n--- Seeded Workers Assignment Coverage ---"
$seededWorkers = @($allEmps.content | Where-Object { (Get-OptionalProp $_ 'mobileNumber') -match '^98100001\d\d$' } | Sort-Object id)
$workersWithOrders = 0
foreach ($w in $seededWorkers) {
    $assignedCount = @($allOrds.content | Where-Object { (Get-OptionalProp $_ 'assignedEmployeeId') -eq $w.id }).Count
    if ($assignedCount -gt 0) { $workersWithOrders++ }
    Write-Host ("  {0,-7} | {1,-22} | {2,-18} | Orders Assigned: {3}" -f $w.employeeCode, $w.fullName, (Get-OptionalProp $w 'stage'), $assignedCount)
}
Write-Host "Stage Workers with >= 1 order: $workersWithOrders / $($seededWorkers.Count)"

Write-Host "`n--- Seeded Customers & Order Counts ---"
$seededCustomers = @($allCusts.content | Where-Object { (Get-OptionalProp $_ 'customerMobile') -match '^98200000\d\d$' } | Sort-Object customerMobile)
foreach ($c in $seededCustomers) {
    Write-Host ("  {0} | {1,-24} | totalOrders: {2}" -f $c.customerMobile, $c.customerName, $c.totalOrders)
}
