"""Run via browser-check.sh with synthetic accounts and a disposable database."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import shutil
import subprocess
import io
import zipfile
import xml.etree.ElementTree as ET
import sys
import uuid

import requests
from selenium import webdriver
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.support.ui import Select, WebDriverWait

web, api, ids = sys.argv[1:]
staff, service, supplier, product = ids.split("|")
password = sys.stdin.read()
options = webdriver.ChromeOptions()
options.binary_location = shutil.which("chromium")
options.add_argument("--headless")
options.add_argument("--disable-dev-shm-usage")


def field(name):
    return driver.find_element(By.CSS_SELECTOR, f'form [name="{name}"]')


def click(label):
    xpath = f"//*[self::button or self::a or self::summary][normalize-space()='{label}']"
    wait.until(lambda d: d.find_element(By.XPATH, xpath)).click()


def visible(label):
    wait.until(lambda d: label in d.execute_script("return document.body?.innerText ?? \"\""), label)
    assert driver.execute_script("return document.documentElement.scrollWidth <= innerWidth"), label


def login(role):
    driver.get(web + "/login")
    field("email").send_keys(role + "@example.test")
    field("password").send_keys(password)
    driver.find_element(By.CSS_SELECTOR, ".auth-button").click()
    visible("Overview")
    if role == "owner":
        visible("Total including cancellations")
        visible("Upcoming bookings")
    elif role == "stylist":
        visible("Completed services")
    driver.find_element(By.CSS_SELECTOR, ".nav-trigger").click()
    menu = wait.until(lambda d: d.find_element(By.CSS_SELECTOR, "dialog.workspace-dialog[open]"))
    menu.find_element(By.CSS_SELECTOR, "input").send_keys("tax policies")
    expected = "Tax policies" if role == "owner" else "No matching pages"
    wait.until(lambda d: expected in menu.text)
    menu.find_element(By.CSS_SELECTOR, '[aria-label="Close menu"]').click()
    session = requests.Session()
    session.cookies.set("salon_session", driver.get_cookie("salon_session")["value"])
    token = session.get(api + "/auth/me", timeout=5).json()["csrfToken"]
    session.headers.update({"Origin": web, "X-CSRF-Token": token})
    for path in ["dashboard", "reports/sales", "expenses", "cash-sessions", "commissions/report", "me/dashboard"]:
        permitted = role == ("stylist" if path == "me/dashboard" else "owner")
        response = session.get(api + "/" + path, timeout=5)
        assert response.status_code == (200 if permitted else 403), (role, path)
    if role != "owner":
        forbidden = api + "/customers/" + str(uuid.uuid4()) + "/care"
        assert session.get(forbidden, timeout=5).status_code == 403
        assert session.post(forbidden, json={}, timeout=5).status_code == 403
        driver.get(web + "/workspace/finance")
        visible("Overview")
        assert "Net sales" not in driver.page_source
    if role == "stylist":
        assert session.get(api + "/appointments?view=grid", timeout=5).status_code == 403
        assert session.get(api + "/me/appointments?view=grid", timeout=5).status_code == 400
    print("Role checks passed", role)
    return session


def logout(session):
    wait.until(lambda d: next((el for el in d.find_elements(By.CSS_SELECTOR, ".workspace-header .workspace-sign-out") if el.is_displayed()), False)).click()
    wait.until(lambda d: "/login" in d.current_url)
    assert session.get(api + "/auth/me", timeout=5).status_code == 401


def customer(session):
    response = session.post(api + "/customers", json=dict(displayName="QA Client", phone="", email=""), timeout=5)
    response.raise_for_status()
    return response.json()


def check_care(session, client):
    path = "/customers/" + client["id"]
    care = api + path + "/care"

    def read():
        response = session.get(care, timeout=5)
        response.raise_for_status()
        assert "no-store" in response.headers["Cache-Control"]
        return response.json()

    initial = read()
    assert initial["profile"] is None and len(initial["items"]) == 1
    fields = dict(kind="profile", consent=True, birthDate="1995-04-08", allergies="QA sensitive",
                  skinNotes="QA private", revision=initial["revision"])
    for invalid in [dict(consent=False), dict(birthDate="2099-01-01"), dict(birthDate="2025-02-29"),
                    dict(allergies="x"*1001), dict(extra="unrecognized")]:
        assert session.post(care, json={**fields, **invalid}, timeout=5).status_code == 400
    driver.get(web + "/workspace" + path)
    visible("Private care record")
    click("Private care record")
    visible("Save private profile")
    field("allergies").send_keys(fields["allergies"])
    field("skinNotes").send_keys(fields["skinNotes"])
    field("consent").click()
    click("Save private profile")
    visible("Private profile saved.")
    assert session.post(care, json=fields, timeout=5).status_code == 409
    fields["revision"] = read()["revision"]
    session.post(care, json=fields, timeout=5).raise_for_status()
    assert read()["profile"]["birthDate"].startswith("1995-04-08")
    driver.refresh()
    visible("Save treatment")
    field("formula").send_keys("QA formula")
    field("colourCode").send_keys("QA-77")
    field("notes").send_keys("QA confidential")
    driver.find_element(By.XPATH, "//form[.//textarea[@name='formula']]//input[@name='consent']").click()
    click("Save treatment")
    visible("Treatment saved.")
    data = read()
    record = data["items"][0]
    assert record["treatment"]["colourCode"] == "QA-77" and record["treatment"]["formula"] == "QA formula"
    other = customer(session)
    wrong = api + "/customers/" + other["id"] + "/care"
    assert session.post(wrong, json=dict(kind="treatment", lineId=record["id"], revision=other["revision"],
                        consent=True, formula="QA", colourCode="", notes=""), timeout=5).status_code == 404
    assert session.get(wrong, timeout=5).json()["items"] == []
    assert session.post(wrong, json=dict(kind="withdraw", revision=other["revision"],
                        confirmed=False), timeout=5).status_code == 400
    archived = session.post(api + "/customers/" + other["id"] + "/archive",
                            json=dict(revision=other["revision"]), timeout=5)
    archived.raise_for_status()
    assert session.post(wrong, json={**fields, "revision": archived.json()["revision"]},
                        timeout=5).status_code == 409
    for url in [path, path+"/history", "/customers"]:
        response = session.get(api + url, timeout=5)
        response.raise_for_status()
        assert all(value not in response.text for value in ["QA sensitive", "QA private", "QA formula", "QA-77", "1995-04-08"])
    click("Withdraw consent and remove private details")
    field("confirmed").click()
    click("Remove private details")
    visible("Private details removed.")
    cleared = read()
    assert cleared["profile"] is None and cleared["items"][0]["treatment"] is None
    assert cleared["items"][0]["id"] == record["id"]
    print("Consent, private care, treatment ownership, stale saves and removal passed")


def book(session):
    date = datetime.now(ZoneInfo("Asia/Colombo")).date() + timedelta(days=1)
    payload = dict(customerId=client["id"], staffId=staff, serviceId=service, startTime="10:00", date=date.isoformat(),
                   expectedDurationMinutes=30, source="WALK_IN", requestId=str(uuid.uuid4()))
    return requests.post(api + "/appointments", json=payload, cookies=session.cookies,
                         headers=session.headers, timeout=10)


def open_service_payment(session, customer_id):
    draft = session.post(api + "/sales", json=dict(requestId=str(uuid.uuid4())), timeout=5).json()
    sale = "/sales/" + draft["id"]
    current = session.patch(api + sale + "/customer", json=dict(customerId=customer_id,
                            revision=draft["revision"]), timeout=5).json()
    session.post(api + sale + "/lines", json=dict(kind="service", itemId=service, staffId=staff,
                 quantity="1", revision=current["revision"], requestId=str(uuid.uuid4())), timeout=5).raise_for_status()
    driver.get(web + "/workspace/checkout/" + draft["id"] + "/payment")
    visible("Post sale")


def check_rewards(session, customer_id):
    path = "/customers/" + customer_id
    session.post(api + path + "/advances", json=dict(kind="RECEIVE", amount="2500", method="CASH",
                 confirmed=True, reason="QA voucher", requestId=str(uuid.uuid4())), timeout=5).raise_for_status()
    driver.get(web + "/workspace" + path)
    visible("Vouchers and loyalty")
    click("Vouchers and loyalty")
    visible("Salon-wide earning policy")
    click("Salon-wide earning policy")
    field("threshold").clear()
    field("threshold").send_keys("1")
    field("confirmed").click()
    click("Save earning policy")
    visible("Rewards updated.")
    field("amount").send_keys("2500")
    expiry = field("expiresOn")
    driver.execute_script("arguments[0].value=arguments[0].min", expiry)
    driver.find_element(By.XPATH, "//form[.//input[@name='expiresOn']]//input[@name='confirmed']").click()
    click("Issue gift voucher")
    visible("Copy the gift code now")
    code = driver.find_element(By.CSS_SELECTOR, ".workspace-notice code").text
    assert len(code) == 32
    click("Hide code and refresh balances")
    visible("Issued vouchers")
    assert code not in driver.page_source
    open_service_payment(session, customer_id)
    click("Use a gift voucher")
    field("voucherCode").send_keys(code)
    field("voucherAmount").send_keys("2500")
    visible("Remaining to collect · LKR 0.00")
    click("Post sale")
    visible("Points earned · 2500")
    assert code not in driver.page_source
    open_service_payment(session, customer_id)
    field("points").send_keys("2500")
    visible("Remaining to collect · LKR 2475.00")
    field("cash").send_keys("2475")
    click("Post sale")
    visible("Points earned · 2475")
    rewards = session.get(api + path + "/rewards", timeout=5)
    assert rewards.json()["points"] == "2475" and code not in rewards.text
    print("Gift voucher issuance, code masking, earning and later redemption verified")


def check_packages(session, customer_id):
    path = "/customers/" + customer_id
    session.post(api + path + "/advances", json=dict(kind="RECEIVE", amount="2500", method="CASH",
                 confirmed=True, reason="QA membership", requestId=str(uuid.uuid4())), timeout=5).raise_for_status()
    driver.get(web + "/workspace" + path)
    visible("Packages and memberships")
    click("Packages and memberships")
    visible("Create a salon offer")
    click("Create a salon offer")
    field("name").send_keys("QA Club")
    Select(field("kind")).select_by_value("MEMBERSHIP")
    field("paid").clear()
    field("paid").send_keys("1")
    field("confirmed").click()
    click("Publish offer")
    visible("Offer published.")
    field("confirmed").click()
    click("Issue pass")
    visible("Prepaid sessions issued.")
    visible("0 redeemed · 2 remaining")
    assert session.get(api + path + "/advances/balance", timeout=5).json()["available"] == "0.00"
    for description in ["prepaid", "complimentary"]:
        open_service_payment(session, customer_id)
        visible("Review payment")
        Select(field("session")).select_by_index(1)
        click("Review payment")
        visible("Remaining to collect · LKR 0.00")
        click("Post sale")
        visible("QA Club (" + description + ")")
    driver.get(web + "/workspace" + path + "?packages=1")
    visible("2 redeemed · 0 remaining")
    print("Membership issue, paid and complimentary redemption verified")


def overview():
    return owner.get(api + "/dashboard", timeout=5).json()


def check_supplier(session):
    def post(path, **body):
        response = session.post(api + "/" + path, json=body, timeout=6)
        response.raise_for_status()
        return response.json()

    def revision():
        return session.get(api + "/" + path, timeout=5).json()["revision"]

    def fill(name, value):
        control = driver.find_element(By.CSS_SELECTOR, f"details[open] form [name={name}]")
        if control.get_attribute("type") == "date":
            driver.execute_script("arguments[0].value=arguments[1]", control, value)
        else:
            control.send_keys(value)

    def record(button):
        driver.find_element(By.CSS_SELECTOR, "details[open] form [name=confirmed]").click()
        click(button)

    today = datetime.now(ZoneInfo("Asia/Colombo")).date().isoformat()
    receipt = post("goods-receipts", requestId=str(uuid.uuid4()), supplierId=supplier, receivedOn=today)
    path = "goods-receipts/" + receipt["id"]
    post(path + "/lines", requestId=str(uuid.uuid4()), revision=revision(),
         productId=product, quantity="4", unitCost="700", lotNumber="LOT-123", expiresOn=today)
    post(path + "/post", revision=revision())
    profile = web + "/workspace/suppliers/" + supplier
    driver.get(profile)
    click("Supplier balance and invoices")
    visible("Receipts awaiting approval")
    driver.find_element(By.CSS_SELECTOR, ".finance details summary").click()
    fill("reference", "INV001")
    fill("amount", "2800")
    fill("issuedOn", today)
    fill("dueOn", today)
    record("Approve invoice")
    visible("Record payment or credit note")
    click("Return stock to supplier")
    Select(field("returnLineId")).select_by_index(1)
    fill("returnQuantity", "1")
    fill("reference", "RETURN001")
    fill("amount", "700")
    fill("returnReason", "Supplier recall")
    record("Post supplier return")
    visible("Supplier recall")
    for method, amount, reference, remaining in [
        ("BANK_TRANSFER", "1800", "PAY001", "300.00"),
        ("CREDIT", "300", "CN001", "0.00"),
    ]:
        driver.get(profile + "/payables")
        click("Record payment or credit note")
        Select(driver.find_element(By.CSS_SELECTOR, "select[name=method]")).select_by_value(method)
        fill("amount", amount)
        fill("reference", reference)
        record("Record entry")
        visible("Outstanding · LKR " + remaining)
    visible("settled")
    click("Correct payment · PAY001")
    click("Replace payment")
    amount = driver.find_element(By.CSS_SELECTOR, "details[open] > form input[name=amount]")
    amount.clear()
    amount.send_keys("1700")
    fill("reason", "Bank statement correction")
    record("Save replacement")
    visible("Outstanding · LKR 100.00")
    visible("Bank statement correction")
    click("Correct payment · PAY001")
    click("Reverse without replacement")
    reversal = driver.find_element(By.CSS_SELECTOR, "details[open] > form:has(input[value=REVERSE])")
    reversal.find_element(By.NAME, "reason").send_keys("Payment cancelled")
    reversal.find_element(By.NAME, "confirmed").click()
    click("Confirm reversal")
    visible("Payment cancelled")
    assert session.get(api + "/suppliers/" + supplier + "/payables", timeout=5).json()["totals"]["outstanding"] == "1800.00"
    print("Supplier ledger flow passed")


def check_transfers(session):
    path = web + "/workspace/stock/valuation?productId=" + product
    for direction, retail, internal in [
        ("TO_INTERNAL", "2.000", "250.000"),
        ("TO_RETAIL", "3.000", "0.000"),
    ]:
        driver.get(path)
        visible("Back-bar transfers")
        click("Transfer stock · ml")
        form = driver.find_element(By.XPATH, "//details[@open]/form[.//select[@name='direction']]")
        Select(form.find_element(By.NAME, "direction")).select_by_value(direction)
        factor = form.find_element(By.NAME, "factor")
        if direction == "TO_INTERNAL":
            factor.send_keys("250")
        else:
            assert factor.get_attribute("readonly") and factor.get_attribute("value") == "250"
        form.find_element(By.NAME, "quantity").send_keys("1")
        form.find_element(By.NAME, "reason").send_keys("Test stock movement")
        form.find_element(By.NAME, "confirmed").click()
        form.find_element(By.CSS_SELECTOR, "button").click()
        visible("Stock entry posted")
        wait.until(lambda d: any(el.text == internal + " ml" for el in d.find_elements(By.CSS_SELECTOR, ".valuation-figures dd")))
        state = session.get(api + "/stock/products/" + product + "/count", timeout=5).json()
        assert state["quantity"] == retail and state["internal"]["quantity"] == internal
    assert state["value"] == "2100.000000" and state["internal"]["value"] == "0.000000"
    print("Back-bar transfers reconciled")


with webdriver.Chrome(service=Service(shutil.which("chromedriver")), options=options) as driver:
    wait = WebDriverWait(driver, 12)
    driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride",
                           dict(width=360, height=820, deviceScaleFactor=1, mobile=True))
    reception = login("receptionist")
    client = customer(reception)
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(book, [reception, reception]))
    assert sorted(r.status_code for r in results) == [201, 409]
    booking = next(r.json()["id"] for r in results if r.ok)
    day = (datetime.now(ZoneInfo("Asia/Colombo")).date() + timedelta(days=1)).isoformat()
    driver.get(web + "/workspace/appointments?date=" + day)
    visible("Stylist grid")
    click("Stylist grid")
    visible("Show openings for")
    visible("QA Bea")
    assert not driver.find_elements(By.CSS_SELECTOR, '[aria-label="Book QA Anu at 10:00"]')
    assert driver.find_elements(By.CSS_SELECTOR, '[aria-label="Book QA Bea at 10:00"]')
    click("Move")
    visible("Exit move")
    slot = wait.until(lambda d: d.find_element(By.CSS_SELECTOR, '[aria-label="Move to QA Bea at 09:00"]'))
    slot.send_keys(Keys.ENTER)
    visible("Move appointment?")
    click("Cancel")
    driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride",
                           dict(width=1360, height=910, deviceScaleFactor=1, mobile=False))
    handle = driver.find_element(By.CSS_SELECTOR, ".move-handle")
    driver.execute_script("arguments[0].scrollIntoView({block:'start'})", handle)
    ActionChains(driver).drag_and_drop(handle, slot).perform()
    visible("Move appointment?")
    click("Cancel")
    driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride",
                           dict(width=360, height=820, deviceScaleFactor=1, mobile=True))
    slot.click()
    visible("Confirm move")
    click("Confirm move")
    visible("Appointment rescheduled.")
    updated = reception.get(api + "/appointments?view=grid&date=" + day, timeout=5).json()["items"]
    assert len(updated) == 1 and updated[0]["startsAt"] == "09:00" and updated[0]["staff"]["displayName"] == "QA Bea"
    stale = reception.post(api + "/appointments/" + booking + "/reschedule",
                           json=dict(date=day, staffId=staff, startTime="11:00", version=0), timeout=5)
    assert stale.status_code == 409 and stale.json()["code"] == "reschedule_stale"
    print("Calendar openings, keyboard, drag, cancellation and stylist change passed")
    driver.get(web + "/workspace/appointments/" + booking)
    for action in ["Mark arrived", "Start service", "Complete service", "Open checkout draft"]:
        visible(action)
        click(action)
    visible("Take payment")
    cart = driver.current_url.split("?")[0]
    logout(reception)
    for role in ["manager", "stylist"]:
        logout(login(role))

    owner = login("owner")
    assert overview()["sales"]["count"] == 0
    driver.get(web + "/workspace/staff")
    click("Staff grades")
    visible("New grade")
    field("name").send_keys("Senior")
    field("description").send_keys("Experienced stylist")
    click("Add grade")
    visible("Grade saved.")
    visible("Experienced stylist")
    driver.get(web + "/workspace/staff/" + staff)
    visible("Commission grade")
    Select(field("grade")).select_by_visible_text("Senior")
    click("Save staff grade")
    visible("Current grade · Senior")
    click("Manage grades")
    visible("Reassign staff before archiving.")
    click("Service rules")
    wait.until(lambda d: any(o.text == "Grade · Senior" for o in Select(field("target")).options))
    print("Grade creation, profile assignment and rule selection verified")
    check_care(owner, client)
    advances = "/customers/" + client["id"] + "/advances"
    driver.get(web + "/workspace/customers/" + client["id"])
    visible("Customer advances")
    click("Customer advances")
    visible("Available advance · LKR 0.00")
    Select(field("kind")).select_by_value("RECEIVE")
    field("amount").send_keys("100")
    field("reason").send_keys("QA bridal advance")
    field("confirmed").click()
    click("Record transaction")
    visible("Available advance · LKR 100.00")
    assert overview()["sales"]["count"] == 0
    check_supplier(owner)
    check_transfers(owner)
    driver.get(web + "/workspace/stock/batches?filter=SOON&q=LOT-123")
    visible("Expires within 30 days")
    visible("Batch LOT-123")
    visible("3.000")
    state = owner.get(api + "/stock/products/" + product + "/count", timeout=5).json()
    owner.post(api + "/stock/transfers", json=dict(requestId=str(uuid.uuid4()), productId=product,
               revision=state["revision"], direction="TO_INTERNAL", factor="250", internalUnit="ml",
               quantity="1", reason="Service station", confirmed=True), timeout=5).raise_for_status()
    driver.get(web + "/workspace/stock/recipes")
    visible("Save ingredient")
    Select(field("serviceId")).select_by_value(service)
    Select(field("productId")).select_by_value(product)
    field("quantity").send_keys("15")
    field("reason").send_keys("Service standard")
    field("confirmed").click()
    click("Save ingredient")
    visible("Ingredient saved")
    driver.get(cart)
    visible("Take payment")
    click("Take payment")
    visible("Post sale")
    visible("Standard 15.000 ml")
    driver.find_element(By.CSS_SELECTOR, 'input[name^="actual:"]').send_keys("17")
    driver.find_element(By.CSS_SELECTOR, 'input[name^="reason:"]').send_keys("Extra length")
    visible("Apply LKR 100.00")
    click("Apply LKR 100.00")
    visible("Remaining to collect · LKR 2400.00")
    amounts = {"cash": "900", "card": "1000", "bank": "500"}
    for name, value in {**amounts, "cashTendered": "1000", "cardReference": "TEST01",
                        "bankReference": "TEST02"}.items():
        field(name).clear()
        field(name).send_keys(value)
    click("Post sale")
    visible("Change LKR 100.00")
    visible("Advance applied")
    click("Share receipt")
    driver.find_element(By.XPATH, "//label[contains(.,'I verified the recipient')]//input").click()
    click("Create link")
    visible("No message sent.")
    shared = driver.find_element(By.CSS_SELECTOR, 'input[aria-label="Private link"]').get_attribute("value")
    driver.get(shared)
    visible("Open document")
    click("Open document")
    visible("Total · LKR 2500.00")
    assert "#" not in driver.current_url
    for width in ["58", "80"]:
        driver.get(cart + "/print?width=" + width)
        visible("Advance applied")
        assert driver.find_element(By.CSS_SELECTOR, ".thermal-preview").get_attribute("data-paper-width") == width
    driver.get(cart)
    visible("Advance applied")
    assert owner.get(api + advances, timeout=5).json()["available"] == "0.00"
    receipt = overview()
    assert receipt["sales"]["count"] == 1 and receipt["sales"]["net"] == "2500.00"
    cash_row = next(row for row in receipt["totals"] if row["method"] == "CASH")
    assert cash_row["advances"] == "100.00" and cash_row["net"] == "1000.00"
    collected = {row["method"]: row["collections"] for row in receipt["totals"]}
    assert collected == {"CASH": "900.00", "CARD": "1000.00", "BANK_TRANSFER": "500.00", "ALL": "2400.00"}
    click("Voids, refunds and correction history")
    visible("Void entire sale")
    click("Void entire sale")
    click("Preview void")
    visible("Record void")
    for index, control in enumerate(driver.find_elements(By.CSS_SELECTOR, 'input[name^="ref"]')):
        control.send_keys(f"VOID0{index}")
    field("reason").send_keys("Fixture cancellation")
    field("confirm").click()
    click("Record void")
    visible("Total reversed LKR 2,500.00")
    reversal_url = driver.current_url
    driver.get(shared)
    visible("Open document")
    click("Open document")
    visible("This link is unavailable")
    print("Shared receipt verified before and after void")
    driver.get(reversal_url)
    visible("Total reversed LKR 2,500.00")
    credit = owner.get(api + advances, timeout=5).json()
    assert credit["available"] == "100.00" and [e["kind"] for e in credit["items"]] == ["RESTORED","APPLIED","RECEIVE"]
    payout = dict(kind="PAYOUT", amount="100", method="CASH", confirmed=True,
                  reason="QA unused advance", requestId=str(uuid.uuid4()))
    owner.post(api + advances, json=payout, timeout=5).raise_for_status()
    assert owner.get(api + advances, timeout=5).json()["available"] == "0.00"
    print("Advance collection, four-way tender, void restoration and payout verified")
    after = overview()
    assert after["sales"]["net"] == "0.00"
    assert all(row["voids"] == collected[row["method"]] and row["net"] == "0.00"
               for row in after["totals"])
    driver.find_element(By.CLASS_NAME, "thermal-back").click()
    visible("Salon refund window")
    driver.get(web + "/workspace/stock/recipes")
    visible("Standard 15.000 ml")
    visible("Actual 17.000 ml")
    visible("Extra length")
    visible("Batch LOT-123")
    print("Service usage and override preserved after void")
    driver.get(web + "/workspace/stock/valuation?productId=" + product)
    visible("Back-bar physical count")
    click("Back-bar physical count")
    form = driver.find_element(By.XPATH, "//details[@open]/form[.//input[@name='unitCost']]")
    form.find_element(By.NAME, "quantity").send_keys("230")
    form.find_element(By.NAME, "reason").send_keys("Measured remainder")
    form.find_element(By.CSS_SELECTOR, "input[type=checkbox]").click()
    form.find_element(By.CSS_SELECTOR, "button").click()
    visible("Count variance -3.000 ml")
    print("Internal physical count reconciled")
    click("Back-bar damage or spoilage")
    loss = driver.find_element(By.XPATH, "//details[@open]/form[.//select[@name='kind']]")
    Select(loss.find_element(By.NAME, "kind")).select_by_value("SPOILAGE")
    loss.find_element(By.NAME, "quantity").send_keys("1")
    loss.find_element(By.NAME, "reason").send_keys("QA spoiled material")
    loss.find_element(By.CSS_SELECTOR, "input[type=checkbox]").click()
    loss.find_element(By.CSS_SELECTOR, "button").click()
    visible("QA spoiled material")
    click("Monthly stock audit")
    visible("Count and loss history")
    visible("Measured remainder")
    visible("QA spoiled material")
    visible("Change -1.000 ml")
    print("Back-bar spoilage and monthly count evidence verified")
    today = datetime.now(ZoneInfo("Asia/Colombo")).date().isoformat()
    def create_record(endpoint, **values):
        response = owner.post(api + "/" + endpoint, json=dict(requestId=str(uuid.uuid4()), **values), timeout=6)
        response.raise_for_status()
        return response.json()

    extra = create_record("goods-receipts", supplierId=supplier, receivedOn=today)
    receipt_path = "goods-receipts/" + extra["id"]
    line = create_record(receipt_path + "/lines", revision=extra["revision"], productId=product, quantity="1", unitCost="700")
    owner.post(api + "/" + receipt_path + "/post", json={"revision": line["revision"]}, timeout=6).raise_for_status()
    ledger = "suppliers/" + supplier + "/payables"
    create_record(ledger, receiptId=extra["id"], reference="INV002", amount="700", issuedOn=today, dueOn=today, confirmed=True)
    driver.get(web + "/workspace/" + ledger)
    click("Split one payment across invoices")
    split = driver.find_element(By.CSS_SELECTOR, "details[open] > form")
    split.find_element(By.NAME, "reference").send_keys("BULK01")
    split.find_element(By.NAME, "amount").send_keys("500")
    Select(split.find_element(By.NAME, "splitMethod")).select_by_value("BANK_TRANSFER")
    for control in split.find_elements(By.CSS_SELECTOR, 'input[name^="allocate:"]'):
        control.send_keys("250")
    split.find_element(By.NAME, "confirmed").click()
    click("Post split payment")
    visible("Reverse entire split payment · BULK01")
    assert owner.get(api + "/" + ledger, timeout=5).json()["totals"]["outstanding"] == "2000.00"
    click("Reverse entire split payment · BULK01")
    undo = driver.find_element(By.CSS_SELECTOR, "details[open] > form")
    undo.find_element(By.NAME, "reason").send_keys("Bank cancellation")
    undo.find_element(By.NAME, "confirmed").click()
    undo.find_element(By.CSS_SELECTOR, "button").click()
    visible("Bank cancellation")
    assert owner.get(api + "/" + ledger, timeout=5).json()["totals"]["outstanding"] == "2500.00"
    print("Split payment and reversal reconciled")
    driver.get(web + "/workspace/reports/sales?method=CARD")
    visible("Payment reconciliation")
    visible("Payment difference 0.00")
    visible("Full amount 2,500.00")
    visible("card · 1,000.00")
    visible("Full amount -2,500.00")
    for fmt in ("pdf", "xlsx"):
        endpoint = driver.find_element(By.CSS_SELECTOR, f'form[action*="format={fmt}"]').get_attribute("action")
        result = requests.post(endpoint, cookies=owner.cookies, headers={"Origin": web}, timeout=30)
        assert result.status_code == 200, (result.status_code, result.content[:100])
        assert "no-store" in result.headers["Cache-Control"]
        assert "attachment" in result.headers["Content-Disposition"]
        if fmt == "pdf":
            assert result.content.startswith(b"%PDF-")
            if shutil.which("pdftotext"):
                content = subprocess.check_output(["pdftotext", "-", "-"], input=result.content)
                assert b"2500.00" in content and b"-1000.00" in content
        else:
            with zipfile.ZipFile(io.BytesIO(result.content)) as workbook:
                sheet = ET.fromstring(workbook.read("xl/worksheets/sheet2.xml"))
                assert not sheet.findall(".//{*}f")
                values = {c.attrib["r"]: c.findtext("{*}v") for c in sheet.findall(".//{*}c")}
                assert sorted(float(values[k]) for k in ("G2", "G3")) == [-1000, 1000]
                assert sorted(float(values[k]) for k in ("F2", "F3")) == [-2500, 2500]
    print("Owner sales report and both downloads reconciled")
    click("Voided bills")
    visible("Full voids by correction date")
    visible("Fixture cancellation")
    visible("Voided 2,500.00")
    for fmt in ("pdf", "xlsx"):
        endpoint = driver.find_element(By.CSS_SELECTOR, f'form[action*="format={fmt}"]').get_attribute("action")
        assert "audit=voids" in endpoint and "method=CARD" in endpoint and "cutoff=" in endpoint
        result = requests.post(endpoint, cookies=owner.cookies, headers={"Origin": web}, timeout=30)
        result.raise_for_status()
        if fmt == "pdf" and shutil.which("pdftotext"):
            content = subprocess.check_output(["pdftotext", "-", "-"], input=result.content)
            assert b"Fixture cancellation" in content and b"2500.00" in content
        if fmt == "xlsx":
            with zipfile.ZipFile(io.BytesIO(result.content)) as workbook:
                assert b"Fixture cancellation" in workbook.read("xl/sharedStrings.xml")
                sheet = ET.fromstring(workbook.read("xl/worksheets/sheet2.xml"))
                assert len(sheet.findall(".//{*}row")) == 2
    click("Discounted bills")
    visible("Discounts by original posting date")
    visible("No matching bills on this page.")
    driver.get(web + "/workspace/reports/sales?audit=voids&from=2025-01-01&to=2025-01-02")
    visible("No matching bills on this page.")
    assert field("to").get_attribute("value") == "2025-01-02"
    print("Owner bill audits and exports verified")
    driver.get(web + "/workspace/commissions")
    visible("Commission history")
    for fmt in ("pdf", "xlsx"):
        endpoint = driver.find_element(By.CSS_SELECTOR, f'form[action*="format={fmt}"]').get_attribute("action")
        assert "cutoff=" in endpoint
        result = requests.post(endpoint, cookies=owner.cookies, headers={"Origin": web}, timeout=30)
        result.raise_for_status()
        if fmt == "pdf" and shutil.which("pdftotext"):
            content = subprocess.check_output(["pdftotext", "-", "-"], input=result.content)
            assert b"QA Cut" in content and b"QA Bea" in content
        if fmt == "xlsx":
            with zipfile.ZipFile(io.BytesIO(result.content)) as workbook:
                assert b"QA Bea" in workbook.read("xl/sharedStrings.xml")
    print("Commission downloads verified")
    check_packages(owner, client["id"])
    check_rewards(owner, client["id"])
    driver.get(web + "/workspace/staff/" + staff)
    click("Attendance and leave")
    visible("Check in now")
    click("Check in now")
    visible("Check out now")
    click("Check out now")
    visible("1 worked")
    driver.get(web + "/workspace/staff/" + staff + "/attendance?date=2025-03-03")
    click("Record leave or correct attendance")
    Select(field("action")).select_by_value("LEAVE")
    field("reason").send_keys("Synthetic leave")
    click("Save entry")
    visible("1 leave")
    print("Staff check-in, checkout and leave verified")
    driver.get(web + "/workspace/staff/" + staff)
    click("Salary advances and loans")
    visible("Advances · LKR 0.00")
    for kind, label, amount, reference, button, expected in [
        ("LOAN", "Record staff loan", "100.01", "QA-LOAN", "Save loan", "Outstanding · LKR 100.01"),
        ("REPAY", "Record bank repayment", "25", "QA-REPAY", "Save repayment", "Outstanding · LKR 75.01")
    ]:
        click(label)
        form = driver.find_element(By.XPATH, f"//form[.//input[@name='kind' and @value='{kind}']]")
        form.find_element(By.NAME, "amount").send_keys(amount)
        form.find_element(By.NAME, "reference").send_keys(reference)
        if kind == "LOAN":
            form.find_element(By.NAME, "months").send_keys("3")
        form.find_element(By.NAME, "confirmed").click()
        click(button)
        visible(expected)
    click("Schedule and repayments")
    visible("QA-REPAY")
    visible("8.34 remaining")
    print("Staff loan, partial bank recovery and installment balance verified")
    attendance = api + "/staff/" + staff + "/attendance"
    revision = owner.get(attendance, timeout=5).json()["revision"]
    owner.post(attendance, json=dict(action="CLOSED", date="2025-03-01", reason="QA review",
               confirmed=True, revision=revision, requestId=str(uuid.uuid4())), timeout=5).raise_for_status()
    driver.get(web + "/workspace/staff/" + staff + "/payroll?month=2025-03")
    visible("Attendance closed")
    for name, value in dict(basic=1000, allowances=100, overtime=50, noPay=20, apit=10,
                            epfBase=1000, etfBase=1100, employeeRate=5, employerRate=10, etfRate=2).items():
        field(name).send_keys(str(value))
    click("Save payroll draft")
    visible("Payroll draft saved.")
    visible("1070.00")
    endpoint = driver.find_element(By.CSS_SELECTOR, 'form[action*="export?draft="]').get_attribute("action")
    result = requests.post(endpoint, cookies=owner.cookies, headers={"Origin": web}, timeout=10)
    assert result.status_code == 200 and result.content.startswith(b"%PDF-")
    assert "no-store" in result.headers["Cache-Control"]
    if shutil.which("pdftotext"):
        content = subprocess.check_output(["pdftotext", "-", "-"], input=result.content)
        assert b"DRAFT" in content and b"1070.00" in content and b"1252.00" in content
    print("Draft payroll net pay, employer cost and private PDF verified")
    click("Approve payroll")
    field("verified").click()
    field("confirmed").click()
    click("Approve and settle deductions")
    visible("APPROVED · Revision 1")
    click("Record completed bank payment")
    field("reference").send_keys("QA-SAL-001")
    field("amount").send_keys("1070")
    field("confirmed").click()
    click("Record payment")
    visible("Download final payslip")
    result = requests.post(endpoint, cookies=owner.cookies, headers={"Origin": web}, timeout=10)
    assert result.status_code == 200 and result.content.startswith(b"%PDF-")
    if shutil.which("pdftotext"):
        content = subprocess.check_output(["pdftotext", "-", "-"], input=result.content)
        assert b"PAYSLIP" in content and b"1070.00" in content and b"DRAFT" not in content
    click("Review salon contributions")
    visible("Total employee EPF 50.00")
    print("Approved payroll, external payment, final PDF and contribution totals verified")
    driver.get(web + "/workspace/reports/profit?date=2025-03-01&scope=month")
    visible("Additional payroll cost")
    visible("1,252.00")
    for fmt in ("pdf", "xlsx"):
        endpoint = driver.find_element(By.CSS_SELECTOR, f'form[action*="format={fmt}"]').get_attribute("action")
        result = requests.post(endpoint, cookies=owner.cookies, headers={"Origin": web}, timeout=30)
        assert result.status_code == 200 and "no-store" in result.headers["Cache-Control"]
        if fmt == "pdf":
            assert result.content.startswith(b"%PDF-")
            if shutil.which("pdftotext"):
                content = subprocess.check_output(["pdftotext", "-", "-"], input=result.content)
                assert b"1252.00" in content and b"Operating result" in content
        else:
            with zipfile.ZipFile(io.BytesIO(result.content)) as workbook:
                sheet = ET.fromstring(workbook.read("xl/worksheets/sheet1.xml"))
                assert not sheet.findall(".//{*}f")
                assert any(c.findtext("{*}v") == "1252" for c in sheet.findall(".//{*}c"))
    driver.get(web + "/workspace/reports/profit?scope=day")
    visible("Item contribution")
    visible("Inventory adjustments")
    print("Daily item contribution and monthly payroll reconciled with PDF and Excel")
    driver.get(web + "/workspace/staff/" + staff + "/payroll?month=2025-04")
    click("Set salary from 2025-04")
    for key, value in [("salaryBasic", "1400"), ("salaryAllowances", "125")]:
        field(key).clear()
        field(key).send_keys(value)
    field("salaryConfirmed").click()
    click("Save salary schedule")
    visible("Salary from 2025-04")
    driver.get(web + "/workspace/staff/" + staff + "/payroll?month=2025-05")
    visible("Salary from 2025-04")
    visible("1400.00 basic")
    print("Effective salary schedule verified")
    owner.post(api + "/expense-categories", json=dict(name="QA refreshments", requestId=str(uuid.uuid4())), timeout=5).raise_for_status()
    driver.get(web + "/workspace/finance?view=access")
    visible("Expense permissions")
    def access_button():
        return driver.find_element(By.XPATH, "//form[contains(., 'receptionist@example.test')]//button")
    access_button().click()
    visible("Revoke access")
    logout(owner)
    submitter = login("receptionist")
    driver.get(web + "/workspace/expenses")
    visible("Submit expense")
    Select(field("categoryId")).select_by_visible_text("QA refreshments")
    Select(field("method")).select_by_value("CASH")
    field("amount").send_keys("75.25")
    field("description").send_keys("QA staff tea")
    field("confirmed").click()
    click("Submit expense")
    visible("Sent for approval.")
    visible("75.25 · pending")
    logout(submitter)
    owner = login("owner")
    driver.get(web + "/workspace/finance?view=expenses&status=PENDING")
    visible("QA staff tea")
    driver.find_element(By.XPATH, "//a[contains(., 'QA staff tea')]").click()
    visible("Approve and post")
    Select(field("source")).select_by_value("OUTSIDE")
    driver.find_element(By.XPATH, "//form[.//select[@name='source']]//input[@name='confirmed']").click()
    click("Approve and post")
    visible("Saved posted")
    driver.get(web + "/workspace/finance?view=access")
    visible("Revoke access")
    access_button().click()
    visible("Saved.")
    wait.until(lambda d: access_button().text == "Allow submissions")
    print("Staff expense permission, submission, owner posting and revocation verified")
    driver.get(web + "/workspace/settings/messages")
    visible("Simulation off")
    field("enabled").click()
    field("confirmed").click()
    click("Save message settings")
    visible("Message settings saved.")
    visible("Simulation on")
    recipient = owner.post(api + "/customers", json=dict(displayName="QA messages", phone="0771234567", email=""), timeout=5)
    recipient.raise_for_status()
    client = recipient.json()
    driver.get(web + "/workspace/customers/" + client["id"])
    click("Appointment messages")
    visible("Phone ending 4567")
    Select(field("channel")).select_by_value("WHATSAPP")
    field("confirmed").click()
    click("Save message preference")
    visible("Message preference saved.")
    book(owner).raise_for_status()
    def simulated(_):
        entries = owner.get(api + "/admin/messages", timeout=5).json()["history"]
        return any(e["kind"] == "CONFIRMATION" and e["status"] == "SIMULATED" for e in entries)
    wait.until(simulated)
    driver.get(web + "/workspace/settings/messages")
    visible("Confirmation · WHATSAPP · SIMULATED")
    visible("Two-hour reminder · WHATSAPP · PENDING")
    assert "0771234567" not in driver.page_source
    print("Consent, simulated confirmation and queued reminder verified")
    logout(owner)
    print("Booking conflict, completed visit, split sale, change and void reconciled")
